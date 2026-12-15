import { execFile } from 'node:child_process'
import fs from 'node:fs'
import { promisify } from 'node:util'
import { currentBranch, writeCommit } from 'isomorphic-git'
import { getRemoteBranch, gitAccessError, pushRepository, readBranch, remoteContains, SyncConflict } from '@host/api-github'
import { repoQueue } from '@host/global'
import { readLocalState, repositoryStatePath, writeAtomic } from '@host/store/repository'
import type { GitHubRepository, SyncStatus } from '@host/types'

const exec = promisify(execFile)
const interval = 20_000
type SyncError = Extract<SyncStatus, { state: 'failed' }>['error']
type Batch = { due: number }
interface State {
  bindingId: string
  lastStart: number
  medicalBatchId?: string
  pending?: { due: number }
  active?: Batch
  error?: SyncError
}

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
  const saved = await readLocalState<State>(path)
  const state: State = { bindingId: repository.id, lastStart: 0 }
  if (saved?.bindingId === repository.id) {
    state.lastStart = saved.lastStart
    state.medicalBatchId = saved.medicalBatchId
    state.error = saved.error
    if (saved.pending) state.pending = { due: saved.pending.due }
    if (saved.active) state.active = { due: saved.active.due }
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
    // 新的变更进来时顺带清掉上次失败状态，下一次上传即可自动重试，而不是一直停在错误里。
    await this.save({
      ...this.state, error: undefined, medicalBatchId: medicalBatchId ?? this.state.medicalBatchId,
      pending: this.state.pending ?? { due: Date.now() },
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
    if ((!this.state.active && !this.state.pending) || this.timer || this.running || this.state.error || this.controller.signal.aborted) return
    // 从上一批实际开始的时间计算窗口，窗口内的新变更共用下一批。
    const deadline = this.state.lastStart + interval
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
      await repoQueue.add(async () => {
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
        await this.prepare()
      })
      if (this.controller.signal.aborted || this.state.error) return
      phase = 'syncPushFailed'
      this.network = this.send()
      await this.network
      await repoQueue.add(async () => {
        if (this.controller.signal.aborted) return
        phase = 'syncStorageFailed'
        await this.save({ ...this.state, active: undefined })
      })
    } catch (error) {
      await repoQueue.add(async () => {
        if (this.controller.signal.aborted) return
        const reason: SyncError = error instanceof SyncConflict ? 'syncConflict' : gitAccessError(error) ?? phase
        const failed = { ...this.state, error: reason }
        await this.save(failed).catch(() => { this.state = failed })
      })
    } finally {
      this.network = undefined
      this.running = false
      this.schedule()
    }
  }

  // 暂存工作区当前所有未提交内容，生成一次新的本地提交。
  private async prepare() {
    const { localProjectPath: dir, branch } = this.repository
    if (await currentBranch({ fs, dir }) !== branch) throw new SyncConflict('Local branch changed')
    if (!await this.git('status', '--porcelain', '--untracked-files=all')) return
    // 此处提交所有，否则可能和ignore冲突导致add返回错误
    await this.git('add', '--all', '--', '.')
    const tree = await this.git('write-tree')
    const base = await readBranch(dir, branch)
    const due = this.state.active?.due ?? Date.now()
    const timestamp = Math.floor(Math.min(due, this.state.lastStart) / 1000)
    const author = { name: 'DSH Health', email: 'dsh-health@localhost', timestamp, timezoneOffset: 0 }
    const oid = await writeCommit({
      fs, dir, commit: { tree, parent: base ? [base] : [], author, committer: author, message: 'Update Health repository' },
    })
    await this.updateBranch(oid, base)
  }

  private async updateBranch(oid: string, base: string | null) {
    await this.git('update-ref', `refs/heads/${this.repository.branch}`, oid, base ?? '0'.repeat(40))
  }

  private isAncestor(ancestor: string, descendant: string) {
    return this.git('merge-base', '--is-ancestor', ancestor, descendant).then(() => true, () => false)
  }

  private async send() {
    const { fullName, localProjectPath, branch } = this.repository
    const { signal } = this.controller
    const local = await readBranch(localProjectPath, branch)
    const tip = await getRemoteBranch(fullName, branch, signal)
    if (!local || local === tip) return
    if (tip && !await this.isAncestor(tip, local)) {
      if (await remoteContains(fullName, local, tip, signal)) return
      throw new SyncConflict('Remote branch moved')
    }
    signal.throwIfAborted()
    await pushRepository(fullName, localProjectPath, branch, `refs/heads/${branch}`, signal, tip)
  }
}
