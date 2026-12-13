import { cleanupResult, getBinding, hasConfiguredRepository } from '@host/binding'
import type { RepositoryResult } from '@host/types'

export async function getRepositoryStatus(): Promise<RepositoryResult> {
  const repository = await getBinding()
  return {
    ok: true, action: 'status', repository,
    needsDisconnect: !repository && hasConfiguredRepository(), cleanup: cleanupResult(),
  }
}
