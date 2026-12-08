import { getBinding } from '../../binding'
import { onInitCtx } from '../../global'
import { withRepositoryLock } from '../../utils/repository-lock'
import type { SyncResult } from '../../types'
import { parseActionRequest } from '../utils'
import { retrySync } from './retry'
import { getSyncStatus } from './status'

async function handleSync(request: Request) {
  const payload = await parseActionRequest<{ action: 'status' | 'retry'; bindingId?: string }>(request)
  const result = await withRepositoryLock(async (): Promise<SyncResult> => {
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
