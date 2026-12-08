import { randomUUID } from 'node:crypto'
import { saveGitHubSettings } from '../../store/github'
import type { WorkspaceContext } from './state'
import { workspaceResult, workspaceTitle } from './utils'

export async function createWorkspace(context: WorkspaceContext) {
  const { bindingId, path, registry } = context
  let owned = context.owned
  let workspace = await registry.resolveByPath(path)
  if (!workspace) {
    // A concurrent caller may register the same path between resolveByPath and create.
    // The registry only applies this title when it creates a new registration.
    const pendingTitle = `${workspaceTitle} (${randomUUID()})`
    workspace = await registry.create(path, pendingTitle)
    if (workspace.path === path && workspace.title === pendingTitle) {
      owned = { id: workspace.id, bindingId, path, pendingTitle }
      try {
        await saveGitHubSettings({ workspace: owned })
      } catch (failure) {
        await registry.delete(workspace.id)
        throw failure
      }
    }
  }
  return workspaceResult({ ...context, owned }, workspace)
}
