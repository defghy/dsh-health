import { hostFailure } from '@host/utils/failure'
import { sync } from '@host/utils/repository-sync'
import { getBinding } from '@host/binding'
import { onInitCtx, repoQueue } from '@host/global'
import type { SyncResult } from '@host/types'

async function handleSync() {
  const result = await repoQueue.add(async (): Promise<SyncResult> => {
    try {
      const repository = await getBinding()
      if (!repository) return { ok: false, error: 'bindingChanged' }
      await sync(repository)
      return { ok: true }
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
