import { retryCleanup } from '../../../binding'
import type { RepositoryResult } from '../../../types'

export async function retryRepositoryCleanup(): Promise<RepositoryResult> {
  return { ok: true, action: 'retryCleanup', cleanup: await retryCleanup() }
}
