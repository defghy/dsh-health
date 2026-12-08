import { disconnectBinding, matchesBinding } from '../../../binding'
import type { AuthorizationResult } from '../../../types'

export async function disconnectAuthorization(bindingId: unknown): Promise<AuthorizationResult> {
  if (!matchesBinding(bindingId)) return { ok: false, error: 'bindingChanged' }
  const cleanup = await disconnectBinding(true)
  return { ok: true, login: null, user: null, cleanup }
}
