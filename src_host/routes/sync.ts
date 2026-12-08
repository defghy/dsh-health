import { getBinding } from '../binding'
import { onInitCtx } from '../global'
import { withRepositoryLock } from '../operations'
import { repositorySync } from '../repository-sync'
import type { SyncResult } from '../types'
import { parseActionRequest } from './utils'

onInitCtx(ctx => {
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/dsh-health/sync',
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      const payload = await parseActionRequest<{ action: 'status' | 'retry'; bindingId?: string }>(request)
      const result = await withRepositoryLock(async (): Promise<SyncResult> => {
        try {
          const repository = await getBinding()
          if (!repository || !payload || (payload.bindingId !== undefined && repository.id !== payload.bindingId)) {
            return { ok: false, error: 'bindingChanged' }
          }
          const worker = await repositorySync(repository)
          return { ok: true, status: payload.action === 'retry' ? await worker.retry() : worker.status() }
        } catch {
          return { ok: false, error: 'syncStorageFailed' }
        }
      })
      return Response.json(result)
    },
  }), 'health: sync route')
})
