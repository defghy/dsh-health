import { execFile } from 'node:child_process'
import fs from 'node:fs'
import { promisify } from 'node:util'
import { currentBranch, deleteRef, readCommit, writeCommit, writeRef } from 'isomorphic-git'
import { getRemoteBranch, pushRepository, remoteContains } from '../api-github'
import { withRepositoryLock } from './repository-lock'
import { readBranch, SyncConflict } from './repository-tree'
import { readLocalState, repositoryStatePath, writeAtomic } from '../store/repository'
import type { GitHubRepository, SyncStatus } from '../types'

const exec = promisify(execFile)
const interval = 20_000
const candidateRef = 'refs/dsh-health/sync'
const emptyTree = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
const localPaths = ['raw', 'parse.json']
type SyncError = Extract<SyncStatus, { state: 'failed' }>['error']
type Candidate = { base: string | null; oid: string; needsIndexUpdate?: boolean }
type Batch = { due: number; candidate?: Candidate }
interface State {
  bindingId: string
  lastStart: number
  medicalBatchId?: string
  pending?: { due: number }
  active?: Batch
  error?: SyncError
}
type SavedState = Omit<State, 'active'> & { active?: Batch & { edits?: unknown } }

let worker: RepositorySync | undefined

// 持有仓库锁时登记同步，等批次开始再暂存当前工作区的变更。
export async function sync(repository: GitHubRepository, medicalBatchId?: string) {
  const target = await repositorySync(repository)
  await target.enqueue(medicalBatchId)
}

export async function repositorySync(repository: GitHubRepository) {
  if (worker?.repository.id === repository.id) return worker
  if (worker) await stopRepositorySync()
  const path = await repositoryStatePath(repository.localProjectPath, 'sync.json')
  const saved = await readLocalState<SavedState>(path)
  const state: State = { bindingId: repository.id, lastStart: 0 }
  if (saved?.bindingId === repository.id) {
    state.lastStart = saved.lastStart
    state.medicalBatchId = saved.medicalBatchId
    state.error = saved.error
    if (saved.pending) state.pending = { due: saved.pending.due }
    if (saved.active) {
      const { due, candidate, edits } = saved.active
      state.active = { due, candidate: candidate && edits ? { ...candidate, needsIndexUpdate: true } : candidate }
    }
  }
  worker = new RepositorySync(repository, path, state)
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

  async enqueue(medicalBatchId?: string) {
    if (medicalBatchId && medicalBatchId === this.state.medicalBatchId) return
    await this.save({
      ...this.state, medicalBatchId: medicalBatchId ?? this.state.medicalBatchId,
      pending: this.state.pending ?? { due: Date.now() + interval },
    })
    this.schedule()
  }

  async enqueueChangedFiles(paths: string[]) {
    if (!paths.length) return
    const changes = await this.git('status', '--porcelain', '--untracked-files=all', '--', ...paths)
    if (changes) await this.enqueue()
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

  private async git(...args: string[]) {
    const dir = this.repository.localProjectPath
    const { stdout } = await exec('git', ['--git-dir=.git', '--work-tree=.', ...args], { cwd: dir })
    return stdout.trim()
  }

  // 锁内更新本地提交，锁外推送，回到锁内保存结果。
  private async run() {
    let phase: SyncError = 'syncCommitFailed'
    this.running = true
    try {
      const prepared = await withRepositoryLock(async () => {
        if (this.controller.signal.aborted || this.state.error) return
        const batch = this.state.active ?? this.state.pending
        if (!batch) return
        phase = 'syncStorageFailed'
        await this.save({
          ...this.state,
          active: batch,
          pending: this.state.active ? this.state.pending : undefined,
          lastStart: Date.now(),
        })
        phase = 'syncCommitFailed'
        return { candidate: await this.prepare() }
      })
      if (!prepared || this.controller.signal.aborted) return
      if (prepared.candidate) {
        phase = 'syncPushFailed'
        this.network = this.send(prepared.candidate)
        await this.network
      }
      await withRepositoryLock(async () => {
        if (this.controller.signal.aborted) return
        phase = 'syncStorageFailed'
        await this.save({ ...this.state, active: undefined })
        if (prepared.candidate) await deleteRef({ fs, dir: this.repository.localProjectPath, ref: candidateRef }).catch(() => undefined)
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

  // 暂存工作区的最新内容，失败重试时沿用已生成的本地 commit。
  private async prepare() {
    const { localProjectPath: dir, branch } = this.repository
    const { candidate, due } = this.state.active
    if (await currentBranch({ fs, dir }) !== branch) throw new SyncConflict('Local branch changed')
    const base = await readBranch(dir, branch)
    if (candidate) {
      if (base === candidate.oid) return candidate
      if (base !== candidate.base) throw new SyncConflict('Local branch changed')
      if (candidate.needsIndexUpdate) await this.git('read-tree', '-m', base ?? emptyTree, candidate.oid)
      await this.updateBranch(candidate)
      return candidate
    }

    if (await this.git('diff', '--cached', '--name-only', '--', ...localPaths)) {
      throw new SyncConflict('Local-only files have staged changes')
    }
    await this.git('add', '--all', '--', '.', ...localPaths.map(path => `:(top,exclude)${path}`))
    const tree = await this.git('write-tree')
    const previousTree = base ? (await readCommit({ fs, dir, oid: base })).commit.tree : emptyTree
    if (tree === previousTree) return
    const author = { name: 'DSH Health', email: 'dsh-health@localhost', timestamp: Math.floor(due / 1000), timezoneOffset: 0 }
    const oid = await writeCommit({
      fs, dir, commit: { tree, parent: base ? [base] : [], author, committer: author, message: 'Update Health repository' },
    })
    await writeRef({ fs, dir, ref: candidateRef, value: oid, force: true })
    const prepared = { base, oid }
    await this.save({ ...this.state, active: { ...this.state.active, candidate: prepared } })
    await this.updateBranch(prepared)
    return prepared
  }

  private async updateBranch({ base, oid }: Candidate) {
    await this.git('update-ref', `refs/heads/${this.repository.branch}`, oid, base ?? '0'.repeat(40))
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
}
