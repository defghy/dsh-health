import { getBinding, normalizeManagedDirectory } from '../binding'
import { getCtx, onInitCtx } from '../global'
import { withRepositoryLock } from '../operations'
import { saveGitHubSettings } from '../store/github'
import type { WorkspaceRequest, WorkspaceResult } from '../types'
import { parseReqQuery } from './utils'

export async function workspaceAction(payload: WorkspaceRequest): Promise<WorkspaceResult> {
  const error = payload?.action === 'create' ? 'workspaceCreateFailed' : 'workspaceReadFailed'
  if (payload?.action !== 'status' && payload?.action !== 'create') return { ok: false, error }
  return withRepositoryLock(async () => {
    try {
      const repository = await getBinding()
      if (!repository || repository.id !== payload.bindingId) return { ok: false, error: 'bindingChanged' }
      const path = await normalizeManagedDirectory(repository.localProjectPath)
      const registry = getCtx().workspaceRegistry
      let workspace = await registry.resolveByPath(path)
      if (!workspace && payload.action === 'create') {
        workspace = await registry.create(path, '健康管理')
        try {
          await saveGitHubSettings({ workspace: { id: workspace.id, bindingId: repository.id, path: workspace.path } })
        } catch (error) {
          await registry.delete(workspace.id)
          throw error
        }
      }
      return { ok: true, workspace: workspace ? { id: workspace.id, title: workspace.title } : null }
    } catch {
      return { ok: false, error }
    }
  })
}

onInitCtx(ctx => {
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/dsh-health/workspace',
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      return Response.json(await workspaceAction(await parseReqQuery<WorkspaceRequest>(request)))
    },
  }), 'health: workspace route')
})
