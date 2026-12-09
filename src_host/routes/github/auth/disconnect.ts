import { disconnectBinding, matchesBinding } from '../../../binding'
import { withMedicalQueuePaused } from '../../../medical/worker'
import type { AuthorizationResult } from '../../../types'

export function disconnectAuthorization(bindingId: unknown) {
  return withMedicalQueuePaused<AuthorizationResult>(async () => {
    const valid = matchesBinding(bindingId)
    return {
      pause: valid,
      async run(scope) {
        if (!valid || !matchesBinding(scope)) return { ok: false, error: 'bindingChanged' }
        const cleanup = await disconnectBinding(true)
        return { ok: true, login: null, user: null, cleanup }
      },
    }
  })
}
