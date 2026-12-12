import { retryCleanup } from '@host/binding'
import type { RepositoryResult } from '@host/types'

export async function retryRepositoryCleanup(): Promise<RepositoryResult> {
  return { ok: true, action: 'retryCleanup', cleanup: await retryCleanup() }
}
