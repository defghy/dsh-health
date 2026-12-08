import { cleanupResult, getBinding, hasConfiguredRepository } from '../../../binding'
import { getGitHubSettings } from '../../../store/github'
import type { RepositoryResult } from '../../../types'

export async function getRepositoryStatus(): Promise<RepositoryResult> {
  const repository = await getBinding()
  return {
    ok: true, action: 'status', repository, disconnectBindingId: getGitHubSettings().binding?.id ?? null,
    needsDisconnect: !repository && hasConfiguredRepository(), cleanup: cleanupResult(),
  }
}
