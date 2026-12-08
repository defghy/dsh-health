import type { RepositoryResult } from '../../../types'
import { bindRepository } from './bind'
import { matchesRepositoryName } from './utils'

export async function downloadRepository(fullName: string, requestedName: unknown): Promise<RepositoryResult> {
  if (!matchesRepositoryName(fullName, requestedName)) {
    return { ok: false, error: 'repoInvalid' }
  }
  return bindRepository(fullName, 'download')
}
