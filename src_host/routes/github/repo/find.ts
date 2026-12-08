import { getRepository } from '../../../api-github'
import type { RepositoryResult } from '../../../types'

export async function findRepository(fullName: string): Promise<RepositoryResult> {
  return { ok: true, action: 'find', fullName, available: !!await getRepository(fullName) }
}
