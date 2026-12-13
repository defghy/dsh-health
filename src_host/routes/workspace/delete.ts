import { saveGitHubSettings } from '@host/store/github'
import type { WorkspaceResult } from '@host/types'
import type { WorkspaceContext } from './state'
import { workspaceResult } from './utils'

export async function deleteWorkspace(context: WorkspaceContext, workspaceId: string): Promise<WorkspaceResult> {
  const { owned, path, registry } = context
  if (!owned || owned.id !== workspaceId) return { ok: false, error: 'workspaceChanged' }
  const id = owned.id as Parameters<typeof registry.get>[0]
  const registered = registry.get(id)
  if (registered && registered.path !== path) return { ok: false, error: 'workspaceChanged' }
  if (registered) await registry.delete(id)
  await saveGitHubSettings({ workspace: null })
  return workspaceResult({ ...context, owned: null }, await registry.resolveByPath(path))
}
