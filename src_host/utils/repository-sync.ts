import fs from 'node:fs'
import { currentBranch, deleteRef, readCommit, readTree, remove, resetIndex, writeCommit, writeRef } from 'isomorphic-git'
import { getRemoteBranch, pushRepository, remoteContains } from '../api-github'
import { withRepositoryLock } from './repository-lock'
import { compareIndex, editTree, readBranch, readTreeEntry, readWorkingFile, snapshotUsers, SyncConflict } from './repository-tree'
import type { Edits } from './repository-tree'
import { readLocalState, repositoryStatePath, writeAtomic } from '../store/repository'
import type { GitHubRepository, SyncStatus } from '../types'

const interval = 20_000
const candidateRef = 'refs/dsh-health/sync'
type SyncError = Extract<SyncStatus, { state: 'failed' }>['error']
type Batch = { edits: Edits; due: number }
type Candidate = { base: string | null; oid: string }
interface State {
  bindingId: string
  lastStart: number
  medicalBatchId?: string
  pending?: Batch
  active?: Batch & { candidate?: Candidate }
  error?: SyncError
}

let worker: RepositorySync | undefined

// Call under withRepositoryLock. Files are captured as Git blobs as soon as the local
// operation succeeds, so later edits cannot replace the contents of a queued batch.
export async function sync(repository: GitHubRepository, paths: Record<string, 'file' | 'delete'>) {
  if (!Object.keys(paths).length) return
  const target = await repositorySync(repository)
  const edits: Edits = {}
  for (const [path, kind] of Object.entries(paths)) {
    edits[path] = kind === 'delete' ? null : await readWorkingFile(repository.localProjectPath, path)
  }
  await target.enqueue(edits)
}

// 归档快照和索引共用一次同步交接，凭批次 ID 在重启后安全重试。
export async function syncMedicalBatch(repository: GitHubRepository, batchId: string, rawFilesPath: string) {
  const target = await repositorySync(repository)
  await target.enqueueMedicalBatch(batchId, rawFilesPath)
}

export async function repositorySync(repository: GitHubRepository) {
  if (worker?.repository.id === repository.id) return worker
  if (worker) await stopRepositorySync()
  const path = await repositoryStatePath(repository.localProjectPath, 'sync.json')
  const saved = await readLocalState<State>(path)
  worker = new RepositorySync(repository, path, saved?.bindingId === repository.id ? saved : {
    bindingId: repository.id, lastStart: 0,
  })
  worker.schedule()
  return worker
}

export async function stopRepositorySync() {
  const current = worker
  worker = undefined
  await current?.stop()
}

class RepositorySync {
  private timer?: ReturnType<typeof setTimeout>
  private running = false
  private controller = new AbortController()
  private network?: Promise<void>

  constructor(readonly repository: GitHubRepository, private path: string, private state: State) {}

  status(): SyncStatus {
    if (this.state.error) return { state: 'failed', error: this.state.error }
    if (this.running) return { state: 'running' }
    return { state: this.state.active || this.state.pending ? 'pending' : 'idle' }
  }

  async enqueue(edits: Edits, medicalBatchId = this.state.medicalBatchId) {
    const previous = this.state.pending
    if (!Object.keys(edits).length) {
      await this.save({ ...this.state, medicalBatchId })
      return
    }
    const merged = { ...previous?.edits }
    for (const [path, edit] of Object.entries(edits)) {
      if (edit === null) {
        for (const child of Object.keys(merged)) {
          if (child.startsWith(`${path}/`)) delete merged[child]
        }
      }
      merged[path] = edit
    }
    await this.save({
      ...this.state, medicalBatchId,
      pending: { due: previous?.due ?? Date.now() + interval, edits: merged },
    })
    this.schedule()
  }

  async enqueueMedicalBatch(batchId: string, rawFilesPath: string) {
    if (this.state.medicalBatchId === batchId) return
    const { localProjectPath: dir, branch } = this.repository
    const base = await readBranch(dir, branch)
    const edits = await snapshotUsers(dir, base, [this.state.active?.edits, this.state.pending?.edits])
    edits[rawFilesPath] = await readWorkingFile(dir, rawFilesPath)
    await this.enqueue(edits, batchId)
  }

  async enqueueChangedFiles(paths: string[]) {
    const { localProjectPath: dir, branch } = this.repository
    const base = await readBranch(dir, branch)
    const queued = { ...this.state.active?.edits, ...this.state.pending?.edits }
    const edits: Edits = {}
    for (const path of paths) {
      const current = await readWorkingFile(dir, path)
      if (!current) throw new SyncConflict('Expected an installed file')
      const previous = Object.hasOwn(queued, path) ? queued[path] : await readTreeEntry(dir, base, path)
      if (current.oid !== previous?.oid || current.mode !== previous?.mode) edits[path] = current
    }
    if (Object.keys(edits).length) await this.enqueue(edits)
  }

  async retry() {
    if (this.state.error) {
      await this.save({ ...this.state, error: undefined })
      this.schedule()
    }
    return this.status()
  }

  async stop() {
    this.controller.abort()
    clearTimeout(this.timer)
    await this.network?.catch(() => undefined)
  }

  schedule() {
    const batch = this.state.active ?? this.state.pending
    if (!batch || this.timer || this.running || this.state.error || this.controller.signal.aborted) return
    const deadline = Math.max(batch.due, this.state.lastStart + interval)
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.run()
    }, Math.max(0, deadline - Date.now()))
    this.timer.unref?.()
  }

  private async save(state: State) {
    await writeAtomic(this.path, JSON.stringify(state))
    this.state = state
  }

  private async run() {
    let phase: SyncError = 'syncCommitFailed'
    try {
      await withRepositoryLock(async () => {
        if (this.controller.signal.aborted || this.running || this.state.error) return
        const batch = this.state.active ?? this.state.pending
        if (!batch) return
        this.running = true
        phase = 'syncStorageFailed'
        await this.save({
          ...this.state,
          active: batch,
          pending: this.state.active ? this.state.pending : undefined,
          lastStart: Date.now(),
        })
        phase = 'syncCommitFailed'
        const candidate = await this.prepare()
        if (candidate) {
          phase = 'syncPushFailed'
          this.network = this.send(candidate)
          // The lock is released before waiting on transport.
          void this.network.catch(() => undefined)
        }
      })
      if (this.controller.signal.aborted || !this.running) return
      await this.network
      await withRepositoryLock(async () => {
        if (this.controller.signal.aborted) return
        phase = 'syncCommitFailed'
        await this.finish()
        phase = 'syncStorageFailed'
        await this.save({ ...this.state, active: undefined })
        if (this.network) await deleteRef({ fs, dir: this.repository.localProjectPath, ref: candidateRef }).catch(() => undefined)
      })
    } catch (error) {
      await withRepositoryLock(async () => {
        if (this.controller.signal.aborted) return
        const failed = { ...this.state, error: error instanceof SyncConflict ? 'syncConflict' as const : phase }
        await this.save(failed).catch(() => { this.state = failed })
      })
    } finally {
      this.network = undefined
      this.running = false
      this.schedule()
    }
  }

  private async prepare() {
    const { localProjectPath: dir, branch } = this.repository
    const { edits, candidate, due } = this.state.active
    if (await currentBranch({ fs, dir }) !== branch) throw new SyncConflict('Local branch changed')
    const base = await readBranch(dir, branch)
    if (candidate) {
      if (base !== candidate.base && base !== candidate.oid) throw new SyncConflict('Local branch changed')
      return candidate
    }
    if ((await compareIndex(dir, base, Object.keys(edits))).some(entry => !entry.unchanged)) {
      throw new SyncConflict('Recorded paths have staged changes')
    }

    const previousTree = base ? (await readCommit({ fs, dir, oid: base })).commit.tree : null
    const tree = await editTree(dir, previousTree, edits)
    if (tree === previousTree || (!base && !(await readTree({ fs, dir, oid: tree })).tree.length)) {
      return
    }
    const author = { name: 'DSH Health', email: 'dsh-health@localhost', timestamp: Math.floor(due / 1000), timezoneOffset: 0 }
    const oid = await writeCommit({
      fs, dir, commit: { tree, parent: base ? [base] : [], author, committer: author, message: 'Update Health repository' },
    })
    await writeRef({ fs, dir, ref: candidateRef, value: oid, force: true })
    const prepared = { base, oid }
    await this.save({ ...this.state, active: { ...this.state.active, candidate: prepared } })
    return prepared
  }

  private async send(candidate: Candidate) {
    const { fullName, localProjectPath, branch } = this.repository
    const { signal } = this.controller
    const tip = await getRemoteBranch(fullName, branch, signal)
    if (tip !== candidate.base) {
      if (tip && await remoteContains(fullName, candidate.oid, tip, signal)) return
      throw new SyncConflict('Remote branch moved')
    }
    signal.throwIfAborted()
    await pushRepository(fullName, localProjectPath, branch, candidateRef, signal, candidate.base)
  }

  private async finish() {
    const { localProjectPath: dir, branch } = this.repository
    const { candidate, edits } = this.state.active
    if (!candidate) return

    const branchTip = await readBranch(dir, branch)
    if ((branchTip !== candidate.base && branchTip !== candidate.oid) || await currentBranch({ fs, dir }) !== branch) {
      throw new SyncConflict('Local branch changed')
    }
    const index = await compareIndex(dir, candidate.base, Object.keys(edits), candidate.oid)
    for (const entry of index) {
      if (!entry.unchanged || entry.alreadyUpdated) continue
      const exists = Object.entries(edits).some(([path, value]) => path === entry.path && value !== null)
      if (exists) await resetIndex({ fs, dir, filepath: entry.path, ref: candidate.oid })
      else await remove({ fs, dir, filepath: entry.path })
    }
    if (branchTip !== candidate.oid) {
      await writeRef({ fs, dir, ref: `refs/heads/${branch}`, value: candidate.oid, force: true })
    }

  }
}
