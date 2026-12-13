import { getBinding } from '@host/binding'
import { onInitCtx, repoQueue } from '@host/global'
import type { SyncResult } from '@host/types'
import { parseActionRequest } from '@host/routes/utils'
import { retrySync } from './retry'
import { getSyncStatus } from './status'

async function handleSync(request: Request) {
  const payload = await parseActionRequest<{ action: 'status' | 'retry'; bindingId?: string }>(request)
  const result = await repoQueue.add(async (): Promise<SyncResult> => {
    try {
      const repository = await getBinding()
      if (!repository || !payload || (payload.bindingId !== undefined && repository.id !== payload.bindingId)) {
        return { ok: false, error: 'bindingChanged' }
      }
      return payload.action === 'retry' ? await retrySync(repository) : await getSyncStatus(repository)
    } catch {
      return { ok: false, error: 'syncStorageFailed' }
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
