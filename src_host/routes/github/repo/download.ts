import type { DownloadPayload, RepositoryResult } from '@host/types'
import { bindRepository } from './bind'
import { matchesRepositoryName } from './utils'

export async function downloadRepository(fullName: string, payload: DownloadPayload): Promise<RepositoryResult> {
  if (!matchesRepositoryName(fullName, payload.fullName)) {
    return { ok: false, error: 'repoInvalid' }
  }
  return bindRepository(fullName, payload)
}
