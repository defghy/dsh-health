import type { RepositoryResult } from '@host/types'
import { bindRepository } from './bind'
import { matchesRepositoryName } from './utils'

export async function createRepository(fullName: string, requestedName: unknown): Promise<RepositoryResult> {
  if (requestedName !== undefined && !matchesRepositoryName(fullName, requestedName)) {
    return { ok: false, error: 'repoInvalid' }
  }
  return bindRepository(fullName, { action: 'create' })
}
