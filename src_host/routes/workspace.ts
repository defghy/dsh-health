import { randomUUID } from 'node:crypto'
import { getBinding, normalizeManagedDirectory } from '../binding'
import { getCtx, onInitCtx } from '../global'
import { withRepositoryLock } from '../operations'
import { getGitHubSettings, saveGitHubSettings } from '../store/github'
import type { WorkspaceRequest, WorkspaceResult } from '../types'
import { parseActionRequest } from './utils'

const workspaceTitle = '健康管理'

export async function workspaceAction(payload: WorkspaceRequest): Promise<WorkspaceResult> {
  const action = payload?.action
  if (action !== 'status' && action !== 'create' && action !== 'delete') return { ok: false, error: 'workspaceReadFailed' }
  return withRepositoryLock(async () => {
    try {
      const repository = await getBinding()
      if (!repository || (payload.bindingId !== undefined && repository.id !== payload.bindingId)) {
        return { ok: false, error: 'bindingChanged' }
      }
      const path = await normalizeManagedDirectory(repository.localProjectPath)
      const registry = getCtx().workspaceRegistry
      const saved = getGitHubSettings().workspace
      let owned = saved?.bindingId === repository.id && saved.path === path ? saved : null

      if (payload.action === 'delete') {
        if (!owned || owned.id !== payload.workspaceId) return { ok: false, error: 'workspaceChanged' }
        const id = owned.id as Parameters<typeof registry.get>[0]
        const registered = registry.get(id)
        if (registered && registered.path !== path) return { ok: false, error: 'workspaceChanged' }
        if (registered) await registry.delete(id)
        await saveGitHubSettings({ workspace: null })
        owned = null
      }

      let workspace = await registry.resolveByPath(path)
      if (!workspace && action === 'create') {
        // A concurrent caller may register the same path between resolveByPath and create.
        // The registry only applies this title when it creates a new registration.
        const pendingTitle = `${workspaceTitle} (${randomUUID()})`
        workspace = await registry.create(path, pendingTitle)
        if (workspace.path === path && workspace.title === pendingTitle) {
          owned = { id: workspace.id, bindingId: repository.id, path, pendingTitle }
          try {
            await saveGitHubSettings({ workspace: owned })
          } catch (failure) {
            await registry.delete(workspace.id)
            throw failure
          }
        }
      }
      if (!workspace) return { ok: true, workspace: null }

      const canDelete = owned?.id === workspace.id && workspace.path === path
      if (canDelete && workspace.title === owned.pendingTitle) await workspace.setTitle(workspaceTitle)
      return { ok: true, workspace: { id: workspace.id, title: workspace.title, canDelete } }
    } catch {
      const error = action === 'delete' ? 'workspaceDeleteFailed'
        : action === 'create' ? 'workspaceCreateFailed' : 'workspaceReadFailed'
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
      return Response.json(await workspaceAction(await parseActionRequest<WorkspaceRequest>(request)))
    },
  }), 'health: workspace route')
})
