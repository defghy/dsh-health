import { getBinding, normalizeManagedDirectory } from '../../binding'
import { getCtx } from '../../global'
import { getGitHubSettings } from '../../store/github'

export async function getWorkspaceContext(bindingId?: string) {
  const repository = await getBinding()
  if (!repository || (bindingId !== undefined && repository.id !== bindingId)) return null

  const path = await normalizeManagedDirectory(repository.localProjectPath)
  const registry = getCtx().workspaceRegistry
  const saved = getGitHubSettings().workspace
  const owned = saved?.bindingId === repository.id && saved.path === path ? saved : null
  return { bindingId: repository.id, path, registry, owned }
}

export type WorkspaceContext = NonNullable<Awaited<ReturnType<typeof getWorkspaceContext>>>
