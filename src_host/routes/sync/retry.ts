import { repositorySync } from '@host/utils/repository-sync'
import type { GitHubRepository, SyncResult } from '@host/types'

export async function retrySync(repository: GitHubRepository): Promise<SyncResult> {
  const worker = await repositorySync(repository)
  await worker.retry()
  return { ok: true }
}
