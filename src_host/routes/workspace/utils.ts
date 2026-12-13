import type { WorkspaceResult } from '@host/types'
import type { WorkspaceContext } from './state'

export const workspaceTitle = '健康管理'

type RegisteredWorkspace = Awaited<ReturnType<WorkspaceContext['registry']['resolveByPath']>>

export async function workspaceResult(
  { path, owned }: WorkspaceContext, workspace: RegisteredWorkspace,
): Promise<WorkspaceResult> {
  if (!workspace) return { ok: true, workspace: null }

  const canDelete = owned?.id === workspace.id && workspace.path === path
  if (canDelete && workspace.title === owned.pendingTitle) await workspace.setTitle(workspaceTitle)
  return { ok: true, workspace: { id: workspace.id, title: workspace.title, canDelete } }
}
