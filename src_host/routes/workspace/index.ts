import { hostFailure } from '@host/utils/failure'
import { onInitCtx, repoQueue } from '@host/global'
import type { WorkspaceRequest, WorkspaceResult } from '@host/types'
import { parseActionRequest } from '@host/routes/utils'
import { createWorkspace } from './create'
import { deleteWorkspace } from './delete'
import { getWorkspaceContext } from './state'
import { getWorkspaceStatus } from './status'

async function handleWorkspace(request: Request) {
  const payload = await parseActionRequest<WorkspaceRequest>(request)
  const action = payload?.action
  if (action !== 'status' && action !== 'create' && action !== 'delete') {
    return Response.json({ ok: false, error: 'workspaceReadFailed' } satisfies WorkspaceResult)
  }

  const result = await repoQueue.add(async (): Promise<WorkspaceResult> => {
    try {
      const workspace = await getWorkspaceContext(payload.bindingId)
      if (!workspace) return { ok: false, error: 'bindingChanged' }

      switch (payload.action) {
        case 'status':
          return await getWorkspaceStatus(workspace)
        case 'create':
          return await createWorkspace(workspace)
        case 'delete':
          return await deleteWorkspace(workspace, payload.workspaceId)
      }
    } catch (cause) {
      const error = action === 'delete' ? 'workspaceDeleteFailed'
        : action === 'create' ? 'workspaceCreateFailed' : 'workspaceReadFailed'
      return hostFailure(error, cause)
    }
  })
  return Response.json(result)
}

onInitCtx(ctx => {
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/dsh-health/workspace',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: handleWorkspace,
  }), 'health: workspace route')
})
