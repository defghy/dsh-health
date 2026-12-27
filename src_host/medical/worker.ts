import { randomUUID } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-subagent'
import { getBinding, normalizeManagedDirectory } from '@host/binding'
import { getCtx, repoQueue } from '@host/global'
import { parsePatients, readPatientFile } from '@host/routes/patients/state'
import { selectedPatient } from '@host/routes/patients/utils'
import { getGitHubSettings } from '@host/store/github'
import type { GitHubRepository } from '@host/types'
import { sync } from '@host/utils/repository-sync'
import { isMissing } from '@host/utils/paths'
import { activeMedicalBatch, readMedicalState, saveMedicalQueue } from './queue'
import type { MedicalBatch } from './queue'
import { archiveMedicalSession, createMedicalSession, medicalAgent, observeMedicalSession, submitMedicalPrompt } from '@host/logic/dsh-session'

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
  run(): Promise<T>
  pause?: boolean
}>) {
  const { bindingId, run, current, release } = await repoQueue.add(async () => {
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
    return await repoQueue.add(async () => {
      if (bindingId !== (getGitHubSettings().binding?.id ?? null)) {
        return { ok: false, error: 'bindingChanged' } as const
      }
      return run()
    })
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

  /** 恢复现有会话，或启动下一批待处理文件。 */
  private async advance() {
    const batch = await repoQueue.add(async () => {
      if (!this.validBinding()) return
      const state = await readMedicalState(this.repository)
      const { queue } = state
      const active = activeMedicalBatch(queue, this.repository.id)
      if (active || this.pauses) return active

      // 仓库索引中的成功状态优先于本地排队记录。
      const pending = queue.files.filter(file => file.state === 'queued'
        && state.rawFiles[file.savedName]?.state !== 'succeeded').slice(0, 50)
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
      await saveMedicalQueue(this.repository, state, pending)
      return next
    })
    if (!batch || !this.validBinding()) return false

    const outcome = await this.runSession(batch)
    if (outcome) {
      await this.settle(batch, outcome)
      await archiveMedicalSession(this.ctx, batch)
    }
    return true
  }

  private async updateBatch(batch: MedicalBatch, update: (record: MedicalBatch) => void) {
    await repoQueue.add(async () => {
      if (!this.validBinding()) return
      const state = await readMedicalState(this.repository)
      const current = state.queue.batches.find(record => record.id === batch.id)
      if (!current) throw new Error('Missing Health parse batch')
      update(current)
      await saveMedicalQueue(this.repository, state)
    })
  }

  /** 等待主会话及其子任务结束，再判断批次结果。 */
  private async runSession(batch: MedicalBatch): Promise<MedicalBatch['terminal']> {
    const signal = this.lifetime.signal
    const agent = medicalAgent(this.ctx, batch)
    const waitSignal = this.pauses ? signal : AbortSignal.any([signal, this.pauseSignal.signal])
    if (agent?.status === 'running') {
      if (batch.state === 'starting' && !this.pauses) {
        const observed = await observeMedicalSession(this.ctx, batch, signal)
        if (observed.accepted) await this.updateBatch(batch, record => { record.state = 'running' })
      }
      if (this.pauses) agent.cancel({ kind: 'user' })
      await waitForIdle(agent.whenIdle(), waitSignal)
      if (waitSignal.aborted) return
    }

    if (agent && medicalAgent(this.ctx, batch) === agent) {
      // 子任务回传结果时可能唤醒主会话，下一次循环重新等待主会话空闲。
      if (await waitForIdle(this.ctx.subagents.waitForTreeWork(agent), waitSignal) || waitSignal.aborted) return
      await this.ctx.sessions.flush(agent.session)
    }
    const observed = await observeMedicalSession(this.ctx, batch, signal)
    const current = medicalAgent(this.ctx, batch)
    if (current !== agent || current?.status === 'running') return
    if (observed.outcome) return observed.outcome
    // 旧队列缓存的结果仅在无法从会话恢复请求时兜底。
    if (!observed.accepted && batch.terminal) return batch.terminal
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
      if (!latest.accepted && medicalAgent(this.ctx, batch)?.status !== 'running') return 'interrupted'
      if (!latest.accepted) throw error
    }
    await this.updateBatch(batch, record => { record.state = 'running' })
  }

  /** 记录会话结束状态，并登记本批改动的 Git 同步。 */
  private async settle(batch: MedicalBatch, outcome: NonNullable<MedicalBatch['terminal']>) {
    await repoQueue.add(async () => {
      if (!this.validBinding()) return
      const state = await readMedicalState(this.repository)
      const { queue } = state
      const current = queue.batches.find(record => record.id === batch.id)
      if (!current) throw new Error('Missing Health parse batch')
      current.state = outcome
      delete current.terminal
      await saveMedicalQueue(this.repository, state)
      await sync(this.repository)
    })
  }
}

function waitForIdle<T>(idle: Promise<T>, signal: AbortSignal) {
  if (signal.aborted) return Promise.resolve()
  return new Promise<T | undefined>((resolve, reject) => {
    const stop = () => resolve(undefined)
    signal.addEventListener('abort', stop, { once: true })
    idle.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop))
  })
}
