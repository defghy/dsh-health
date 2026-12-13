import type { WorkspaceContext } from './state'
import { workspaceResult } from './utils'

export async function getWorkspaceStatus(context: WorkspaceContext) {
  return workspaceResult(context, await context.registry.resolveByPath(context.path))
}
