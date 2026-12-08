import { disconnectBinding, matchesBinding } from '../../../binding'
import type { RepositoryResult } from '../../../types'

export async function disconnectRepository(bindingId: unknown): Promise<RepositoryResult> {
  if (!matchesBinding(bindingId)) return { ok: false, error: 'bindingChanged' }
  return { ok: true, action: 'disconnect', cleanup: await disconnectBinding(false) }
}
