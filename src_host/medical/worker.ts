import { randomUUID } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import type { Context } from '@deepseek-ai/cordis'
import { getBinding, normalizeManagedDirectory } from '../binding'
import { getCtx } from '../global'
import { parsePatients, readPatientFile } from '../routes/patients/state'
import { selectedPatient } from '../routes/patients/utils'
import { getGitHubSettings } from '../store/github'
import type { GitHubRepository } from '../types'
import { isMissing } from '../utils/paths'
import { syncMedicalUsers } from '../utils/repository-sync'
import { withRepositoryLock } from '../utils/repository-lock'
import { rawDirectory, readMedicalQueue, saveMedicalQueue } from './queue'
import type { MedicalBatch } from './queue'
import { createMedicalSession, medicalAgent, observeMedicalSession, submitMedicalPrompt } from './session'

let worker: MedicalWorker | undefined
let retiring: Promise<void> | undefined

export function wakeMedicalQueue(repository: GitHubRepository) {
  ensureMedicalWorker(repository)?.wake()
}

function ensureMedicalWorker(repository: GitHubRepository) {
  if (worker?.repository.id === repository.id) return worker
  const ctx = getCtx()
  if (!ctx.sessionController || !ctx.agents || !ctx.sessionQuery || !ctx.sessions) return
  stopMedicalQueue()
  worker = new MedicalWorker(repository, ctx, retiring)
  return worker
}

export function stopMedicalQueue(bindingId?: string) {
  if (bindingId && worker?.repository.id !== bindingId) return
  if (worker) retiring = worker.dispose()
  worker = undefined
}

// Prepare and recheck under the repository lock. Waiting outside it lets status reads
// and the worker's final settlement continue while a confirmation is being applied.
export async function withMedicalQueuePaused<T>(prepare: () => Promise<{
  run(bindingId: string | null): Promise<T>
  pause?: boolean
}>) {
  const { bindingId, run, current, release } = await withRepositoryLock(async () => {
    const operation = await prepare()
    const binding = getGitHubSettings().binding
    let current: MedicalWorker | undefined
    if (operation.pause !== false && binding) {
      if (worker?.repository.id === binding.id) current = worker
      else {
        const pathExists = await lstat(binding.localProjectPath).catch(error => {
          if (!isMissing(error)) throw error
          return undefined
        })
        if (pathExists?.isDirectory()) {
          await normalizeManagedDirectory(binding.localProjectPath)
          current = ensureMedicalWorker(binding)
        }
      }
    }
    return { bindingId: binding?.id ?? null, run: operation.run, current, release: current?.pause() }
  })
  try {
    await current?.wait()
    return await withRepositoryLock(() => run(bindingId))
  } finally {
    release?.()
  }
}

class MedicalWorker {
  private readonly lifetime = new AbortController()
  private pauseSignal = new AbortController()
  private pauses = 0
  private requested = false
  private work?: Promise<void>

  constructor(readonly repository: GitHubRepository, private readonly ctx: Context, private readonly predecessor?: Promise<void>) {}

  dispose() {
    this.lifetime.abort()
    return this.work ?? this.predecessor
  }

  pause() {
    this.pauses++
    this.pauseSignal.abort()
    this.wake()
    return () => {
      this.pauses--
      if (!this.pauses) {
        this.pauseSignal = new AbortController()
        this.wake()
      }
    }
  }

  async wait() {
    while (this.work) await this.work
  }

  wake() {
    this.requested = true
    if (this.work || this.lifetime.signal.aborted) return
    this.work = this.drain().finally(() => {
      this.work = undefined
      if (this.requested && !this.lifetime.signal.aborted) this.wake()
    })
  }

  private async drain() {
    await this.predecessor
    while (this.requested && !this.lifetime.signal.aborted) {
      this.requested = false
      try {
        if (await this.advance()) this.requested = true
      } catch {
        if (this.lifetime.signal.aborted) return
        await delay(1000, undefined, { signal: this.lifetime.signal, ref: false }).catch(() => undefined)
        this.requested = true
      }
    }
  }

  private validBinding() {
    return !this.lifetime.signal.aborted && getGitHubSettings().binding?.id === this.repository.id
  }

  private async advance() {
    const batch = await withRepositoryLock(async () => {
      if (!this.validBinding()) return
      const queue = await readMedicalQueue(this.repository)
      const handoff = queue.batches.find(batch => batch.bindingId === this.repository.id && batch.syncPending)
      if (handoff && !this.pauses) {
        await syncMedicalUsers(this.repository, handoff.id)
        delete handoff.syncPending
        await saveMedicalQueue(this.repository, queue)
      }
      const active = queue.batches.find(batch => batch.bindingId === this.repository.id
        && (batch.state === 'starting' || batch.state === 'running'))
      if (active || this.pauses) return active

      const pending = queue.files.filter(file => file.state === 'queued').slice(0, 50)
      if (!pending.length || (await getBinding())?.id !== this.repository.id) return
      const patient = selectedPatient(this.repository, parsePatients(await readPatientFile(this.repository)))
      if (!patient) return

      const next: MedicalBatch = {
        id: randomUUID(), bindingId: this.repository.id, files: pending.map(file => file.savedName),
        patient, sessionId: randomUUID(), requestId: randomUUID(), state: 'starting',
      }
      for (const file of pending) {
        file.state = 'parsing'
        file.batchId = next.id
      }
      queue.batches.push(next)
      await saveMedicalQueue(this.repository, queue)
      return next
    })
    if (!batch || !this.validBinding()) return false

    const outcome = batch.terminal ?? await this.runSession(batch)
    if (outcome) {
      // Remember the conversation result before touching raw/, which may be temporarily unreadable.
      if (!batch.terminal) await this.updateBatch(batch, record => { record.terminal = outcome })
      await this.settle(batch, outcome)
    }
    return true
  }

  private async updateBatch(batch: MedicalBatch, update: (record: MedicalBatch) => void) {
    await withRepositoryLock(async () => {
      if (!this.validBinding()) return
      const queue = await readMedicalQueue(this.repository)
      const current = queue.batches.find(record => record.id === batch.id)
      if (!current) throw new Error('Missing Health parse batch')
      update(current)
      await saveMedicalQueue(this.repository, queue)
    })
  }

  private async runSession(batch: MedicalBatch): Promise<MedicalBatch['terminal']> {
    const signal = this.lifetime.signal
    const agent = medicalAgent(this.ctx, batch)
    if (agent?.status === 'running') {
      if (batch.state === 'starting' && !this.pauses) {
        const observed = await observeMedicalSession(this.ctx, batch, signal)
        if (observed.accepted) await this.updateBatch(batch, record => { record.state = 'running' })
      }
      if (this.pauses) agent.cancel({ kind: 'user' })
      const waitSignal = this.pauses ? signal : AbortSignal.any([signal, this.pauseSignal.signal])
      await waitForIdle(agent.whenIdle(), waitSignal)
      if (waitSignal.aborted) return
    }

    // A live observation may contain events that have yet to reach the persisted log.
    if (agent && medicalAgent(this.ctx, batch) === agent) await this.ctx.sessions.flush(agent.session)
    const observed = await observeMedicalSession(this.ctx, batch, signal)
    if (observed.outcome) return observed.outcome
    if (medicalAgent(this.ctx, batch)?.status === 'running') return
    if (observed.accepted || batch.state === 'running' || this.pauses) return 'interrupted'

    try {
      if (!this.validBinding()) return
      const { sessionId } = await createMedicalSession(this.ctx, this.repository.localProjectPath, batch)
      if (sessionId !== batch.sessionId) {
        await this.updateBatch(batch, record => { record.sessionId = sessionId })
        batch.sessionId = sessionId
      }
      if (!this.validBinding()) return
      if (this.pauses) return 'interrupted'
      await submitMedicalPrompt(this.ctx, batch, signal)
    } catch (error) {
      if (signal.aborted) return
      // Admission can fail after the Session recorded the request. Recheck the log before settling.
      const latest = await observeMedicalSession(this.ctx, batch, signal)
      if (latest.outcome) return latest.outcome
      if (!latest.accepted && medicalAgent(this.ctx, batch)?.status !== 'running') return 'interrupted'
      if (!latest.accepted) throw error
    }
    await this.updateBatch(batch, record => { record.state = 'running' })
  }

  private async settle(batch: MedicalBatch, outcome: NonNullable<MedicalBatch['terminal']>) {
    await withRepositoryLock(async () => {
      if (!this.validBinding()) return
      const queue = await readMedicalQueue(this.repository)
      const current = queue.batches.find(record => record.id === batch.id)
      const raw = await rawDirectory(this.repository)
      for (const file of queue.files) {
        if (file.batchId !== batch.id) continue
        try {
          if (!raw) {
            file.state = 'succeeded'
          } else {
            await lstat(join(raw, file.savedName))
            file.state = 'failed'
          }
        } catch (error) {
          if (!isMissing(error)) throw error
          file.state = 'succeeded'
        }
      }
      current.state = outcome
      if (outcome === 'completed') current.syncPending = true
      delete current.terminal
      await saveMedicalQueue(this.repository, queue)
    })
  }
}

function waitForIdle(idle: Promise<void>, signal: AbortSignal) {
  if (signal.aborted) return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    const stop = () => resolve()
    signal.addEventListener('abort', stop, { once: true })
    idle.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
  })
}
