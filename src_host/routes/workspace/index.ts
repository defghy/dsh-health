import { onInitCtx } from '../../global'
import { withRepositoryLock } from '../../utils/repository-lock'
import type { WorkspaceRequest, WorkspaceResult } from '../../types'
import { parseActionRequest } from '../utils'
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

  const result = await withRepositoryLock(async (): Promise<WorkspaceResult> => {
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
    } catch {
      const error = action === 'delete' ? 'workspaceDeleteFailed'
        : action === 'create' ? 'workspaceCreateFailed' : 'workspaceReadFailed'
      return { ok: false, error }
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
