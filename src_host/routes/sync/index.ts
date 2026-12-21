import { hostFailure } from '@host/utils/failure'
import { getRemoteBranchHead, gitAccessError, SyncConflict } from '@host/api-github'
import { repositorySync } from '@host/utils/repository-sync'
import { getBinding } from '@host/binding'
import { onInitCtx, repoQueue } from '@host/global'
import { activeMedicalBatch, readMedicalQueue } from '@host/medical/queue'
import type { PullCheckResult, PullResult, SyncResult } from '@host/types'
import { parseActionRequest } from '@host/routes/utils'
import { retrySync } from './retry'
import { getSyncStatus } from './status'

// 远端查询不占用业务队列，有更新时才串行操作本地仓库。
async function pullRepository(action: 'checkPull' | 'pull'): Promise<PullCheckResult | PullResult> {
  try {
    const repository = await getBinding()
    if (!repository) return { ok: false, error: 'bindingChanged' }
    const tip = action === 'checkPull' ? await getRemoteBranchHead(repository.fullName, repository.branch) : null
    return await repoQueue.add(async (): Promise<PullCheckResult | PullResult> => {
      if ((await getBinding())?.id !== repository.id) return { ok: false, error: 'bindingChanged' }
      // 归档会话在队列外写文件，检查和实际拉取都要避开活动批次。
      if (activeMedicalBatch(await readMedicalQueue(repository.id), repository.id)) {
        return action === 'checkPull' ? { ok: true, needsPull: false } : { ok: true, updated: false }
      }
      const worker = await repositorySync(repository)
      if (action === 'checkPull') return { ok: true, needsPull: !!tip && await worker.needsPull(tip) }
      return { ok: true, updated: await worker.pull() }
    })
  } catch (error) {
    return hostFailure(error instanceof SyncConflict ? 'syncConflict' : gitAccessError(error) ?? 'repoDownloadFailed', error)
  }
}

async function handleSync(request: Request) {
  const payload = await parseActionRequest<{ action: 'status' | 'retry' | 'checkPull' | 'pull'; bindingId?: string }>(request)
  if (payload?.action === 'checkPull' || payload?.action === 'pull') {
    return Response.json(await pullRepository(payload.action))
  }
  const result = await repoQueue.add(async (): Promise<SyncResult> => {
    try {
      const repository = await getBinding()
      if (!repository || !payload || (payload.bindingId !== undefined && repository.id !== payload.bindingId)) {
        return { ok: false, error: 'bindingChanged' }
      }
      return payload.action === 'retry' ? await retrySync(repository) : await getSyncStatus(repository)
    } catch (error) {
      return hostFailure('syncStorageFailed', error)
    }
  })
  return Response.json(result)
}

onInitCtx(ctx => {
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/dsh-health/sync',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: handleSync,
  }), 'health: sync route')
})
