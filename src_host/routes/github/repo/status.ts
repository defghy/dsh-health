import { cleanupResult, getBinding, hasConfiguredRepository } from '@host/binding'
import { getGitHubSettings } from '@host/store/github'
import type { RepositoryResult } from '@host/types'

export async function getRepositoryStatus(): Promise<RepositoryResult> {
  const repository = await getBinding()
  return {
    ok: true, action: 'status', repository, disconnectBindingId: getGitHubSettings().binding?.id ?? null,
    needsDisconnect: !repository && hasConfiguredRepository(), cleanup: cleanupResult(),
  }
}
