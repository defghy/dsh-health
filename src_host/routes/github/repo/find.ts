import { getRepository } from '@host/api-github'
import type { RepositoryResult } from '@host/types'

export async function findRepository(fullName: string): Promise<RepositoryResult> {
  return { ok: true, action: 'find', fullName, available: !!await getRepository(fullName) }
}
