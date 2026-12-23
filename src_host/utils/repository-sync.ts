import fs from 'node:fs'
import { add, commit, currentBranch, isDescendent, remove, statusMatrix } from 'isomorphic-git'
import PQueue from 'p-queue'
import { getRemoteBranchHead, gitAccessError, pullRepository, pushRepository, readBranch, SyncConflict } from '@host/api-github'
import { pushClient } from '@host/api-push'
import { repoQueue } from '@host/global'
import { activeMedicalBatch, readMedicalQueue } from '@host/medical/queue'
import { SYNC_STATUS_EVENT, type GitHubRepository, type SyncError, type PushSyncStatus } from '@host/types'
import { waitTime } from './wait-time'

function pushStatus(data: PushSyncStatus) {
  pushClient(SYNC_STATUS_EVENT, data)
}

let worker: RepositorySync | undefined

export async function sync(repository: GitHubRepository) {
  const target = await repositorySync(repository)
  target.enqueue()
}

export async function repositorySync(repository: GitHubRepository) {
  if (worker?.repository.id === repository.id && worker.repository.localProjectPath === repository.localProjectPath) return worker
  if (worker) await stopRepositorySync()
  worker = new RepositorySync(repository)
  return worker
}

export async function stopRepositorySync() {
  const current = worker
  worker = undefined
  if (current) pushStatus({ status: 'idle' })
  await current?.stop()
}

class RepositorySync {
  private queue = new PQueue({ concurrency: 1 })
  private controller = new AbortController()
  private timer = setInterval(() => this.enqueue(), 60_000)
  private pushing?: Promise<void>

  constructor(readonly repository: GitHubRepository) {
    // 首批在下一轮事件循环执行，合并启动期间登记的变更。
    void this.queue.add(() => waitTime(0))
    this.enqueue()
  }

  stop() {
    clearInterval(this.timer)
    this.controller.abort()
    this.queue.clear()
    // 解绑本身可能占用 repoQueue，只等待队列外正在执行的推送。
    return this.pushing?.catch(() => undefined)
  }

  // 同步和节流同时开始，执行期间最多保留一次后续同步。
  enqueue() {
    if (this.queue.size) return
    void this.queue.add(async () => {
      await Promise.all([this.commitPullPush(), waitTime(20_000)])
    })
  }

  private async archiving() {
    const { id } = this.repository
    return !!activeMedicalBatch(await readMedicalQueue(id), id)
  }

  // 本地写入与业务操作串行，查询远端和推送不阻塞业务队列。
  private async commitPullPush() {
    const { fullName, localProjectPath: dir, branch } = this.repository
    const { signal } = this.controller
    let phase: SyncError = 'syncStorageFailed'
    let result: PushSyncStatus = { status: 'idle' }
    try {
      const local = await repoQueue.add(async () => {
        if (signal.aborted || await this.archiving()) return
        phase = 'syncCommitFailed'
        await this.prepare()
        return readBranch(dir, branch)
      })
      if (!local || signal.aborted) return

      phase = 'repoDownloadFailed'
      const tip = await getRemoteBranchHead(fullName, branch, signal)
      if (local === tip || signal.aborted) return
      if (tip && !await isDescendent({ fs, dir, oid: local, ancestor: tip }).catch(() => false)) {
        const updated = await repoQueue.add(async () => {
          if (signal.aborted || await this.archiving() || (await this.changes()).length) return false
          pushStatus({ status: 'pull' })
          await pullRepository(fullName, dir, branch, signal)
          return await readBranch(dir, branch) !== local
        })
        if (updated) result = { status: 'idle', updated: true }
        // 只允许快进，拉取成功后本地已经与远端一致。
        return
      }

      phase = 'syncPushFailed'
      if (await this.archiving() || signal.aborted) return
      pushStatus({ status: 'push' })
      this.pushing = pushRepository(fullName, dir, branch, `refs/heads/${branch}`, signal, tip)
      await this.pushing
    } catch (error) {
      result = { status: 'error', error: error instanceof SyncConflict ? 'syncConflict' : gitAccessError(error) ?? phase }
    } finally {
      this.pushing = undefined
      if (!signal.aborted) pushStatus(result)
    }
  }

  private async changes() {
    const rows = await statusMatrix({ fs, dir: this.repository.localProjectPath })
    return rows.filter(([, head, workdir, stage]) => head !== workdir || head !== stage)
  }

  // 暂存工作区当前所有未提交内容，生成一次新的本地提交。
  private async prepare() {
    const { localProjectPath: dir, branch } = this.repository
    if (await currentBranch({ fs, dir }) !== branch) throw new SyncConflict('Local branch changed')
    const changes = await this.changes()
    if (!changes.length) return
    pushStatus({ status: 'commit' })
    // add 只遍历现存文件，已删除的文件需要从暂存区显式移除。
    const deleted = changes.filter(([, , workdir, stage]) => !workdir && stage).map(([path]) => path)
    if (deleted.length) await remove({ fs, dir, filepath: deleted })
    await add({ fs, dir, filepath: '.' })
    const author = { name: 'DSH Health', email: 'dsh-health@localhost' }
    await commit({ fs, dir, author, committer: author, message: 'Update Health repository' })
  }
}
