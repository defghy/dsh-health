import { repositorySync } from '../../utils/repository-sync'
import type { GitHubRepository, SyncResult } from '../../types'

export async function getSyncStatus(repository: GitHubRepository): Promise<SyncResult> {
  const worker = await repositorySync(repository)
  return { ok: true, status: worker.status() }
}
