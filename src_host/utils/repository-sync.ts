import { execFile } from 'node:child_process'
import fs from 'node:fs'
import { promisify } from 'node:util'
import { currentBranch, writeCommit } from 'isomorphic-git'
import PQueue from 'p-queue'
import { getRemoteBranchHead, gitAccessError, pullRepository, pushRepository, readBranch, remoteContains, SyncConflict } from '@host/api-github'
import { readLocalState, repositoryStatePath, writeAtomic } from '@host/store/repository'
import type { GitHubRepository, SyncStatus } from '@host/types'
import { waitTime } from './wait-time'

const exec = promisify(execFile)
const interval = 20_000
type SyncError = Extract<SyncStatus, { state: 'failed' }>['error']
type Batch = { due: number }
interface State {
  bindingId: string
  medicalBatchId?: string
  pending?: Batch
  active?: Batch
  error?: SyncError
}

let worker: RepositorySync | undefined

// 只登记同步，批次开始时再读取工作区。
export async function sync(repository: GitHubRepository, medicalBatchId?: string) {
  const target = await repositorySync(repository)
  await target.enqueue(medicalBatchId)
}

export async function repositorySync(repository: GitHubRepository) {
  if (worker?.repository.id === repository.id && worker.repository.localProjectPath === repository.localProjectPath) return worker
  if (worker) await stopRepositorySync()
  const path = await repositoryStatePath(repository.localProjectPath, 'sync.json')
  const saved = await readLocalState<State>(path)
  const state = saved?.bindingId === repository.id ? saved : { bindingId: repository.id }
  worker = new RepositorySync(repository, path, state)
  return worker
}

export async function stopRepositorySync() {
  const current = worker
  worker = undefined
  await current?.stop()
}

class RepositorySync {
  private sendQueue = new PQueue({ concurrency: 1 })
  private writes = new PQueue({ concurrency: 1 })
  private running?: Promise<void>
  private controller = new AbortController()

  constructor(readonly repository: GitHubRepository, private path: string, private state: State) {
    // 首批在下一轮事件循环执行，合并启动期间登记的变更。
    void this.sendQueue.add(() => waitTime(0))
    this.queueSend()
  }

  status(): SyncStatus {
    if (this.state.error) return { state: 'failed', error: this.state.error }
    if (this.running) return { state: 'running' }
    return { state: this.state.active || this.state.pending ? 'pending' : 'idle' }
  }

  async enqueue(medicalBatchId?: string) {
    if (medicalBatchId && medicalBatchId === this.state.medicalBatchId) return
    await this.save(state => ({
      error: undefined,
      medicalBatchId: medicalBatchId ?? state.medicalBatchId,
      pending: state.pending ?? { due: Date.now() },
    }))
    this.queueSend()
  }

  async enqueueChangedFiles(paths: string[]) {
    if (!paths.length) return
    const changes = await this.git('status', '--porcelain', '--untracked-files=all', '--', ...paths)
    if (changes) await this.enqueue()
  }

  async needsPull(tip: string) {
    if (this.status().state !== 'idle') return false
    const { localProjectPath, branch } = this.repository
    const local = await readBranch(localProjectPath, branch)
    if (!local || local === tip || await this.isAncestor(tip, local)) return false
    return !await this.git('status', '--porcelain', '--untracked-files=all')
  }

  // 检查和拉取之间可能产生本地改动，只快进空闲且干净的工作区。
  async pull() {
    if (this.status().state !== 'idle') return false
    const { fullName, localProjectPath: dir, branch } = this.repository
    const local = await readBranch(dir, branch)
    if (!local || await this.git('status', '--porcelain', '--untracked-files=all')) return false

    await pullRepository(fullName, dir, branch, this.controller.signal)
    return await readBranch(dir, branch) !== local
  }

  async retry() {
    if (this.state.error) {
      await this.save(() => ({ error: undefined }))
      this.queueSend()
    }
    return this.status()
  }

  async stop() {
    this.controller.abort()
    // 停止时只等当前 Git 操作结束，跳过剩余的节流时间。
    await this.running
    await this.writes.onIdle()
  }

  // 最多保留一个待执行批次，提交推送和 20 秒等待同时开始。
  private queueSend() {
    if (this.sendQueue.size || this.state.error || (!this.state.active && !this.state.pending)) return
    void this.sendQueue.add(async () => {
      if (this.controller.signal.aborted || this.state.error) return
      this.running = this.commitAndPush()
      await Promise.all([waitTime(interval), this.running])
    })
  }

  // 入队和推送完成可能同时更新 sync.json，轮到写入时再合并最新状态。
  private save(patch: (state: State) => Partial<State>) {
    return this.writes.add(async () => {
      const next = { ...this.state, ...patch(this.state) }
      await writeAtomic(this.path, JSON.stringify(next))
      this.state = next
    })
  }

  private async git(...args: string[]) {
    const dir = this.repository.localProjectPath
    const { stdout } = await exec('git', ['--git-dir=.git', '--work-tree=.', ...args], { cwd: dir })
    return stdout.trim()
  }

  // 同一批次串行完成本地提交和远端推送，失败时保留批次供重试。
  private async commitAndPush() {
    let phase: SyncError = 'syncStorageFailed'
    try {
      await this.save(state => ({
        active: state.active ?? state.pending,
        pending: state.active ? state.pending : undefined,
      }))
      phase = 'syncCommitFailed'
      await this.prepare()
      if (this.controller.signal.aborted) return
      phase = 'syncPushFailed'
      await this.send()
      if (this.controller.signal.aborted) return
      phase = 'syncStorageFailed'
      await this.save(() => ({ active: undefined }))
      this.queueSend()
    } catch (error) {
      if (this.controller.signal.aborted) return
      const reason = error instanceof SyncConflict ? 'syncConflict' : gitAccessError(error) ?? phase
      await this.save(() => ({ error: reason })).catch(() => { this.state.error = reason })
    } finally {
      this.running = undefined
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
    const timestamp = Math.floor(Math.min(due, Date.now()) / 1000)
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
    const tip = await getRemoteBranchHead(fullName, branch, signal)
    if (!local || local === tip) return
    if (tip && !await this.isAncestor(tip, local)) {
      if (await remoteContains(fullName, local, tip, signal)) return
      throw new SyncConflict('Remote branch moved')
    }
    signal.throwIfAborted()
    await pushRepository(fullName, localProjectPath, branch, `refs/heads/${branch}`, signal, tip)
  }
}
