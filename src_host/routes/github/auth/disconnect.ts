import { disconnectBinding, matchesBinding } from '@host/binding'
import { withMedicalQueuePaused } from '@host/medical/worker'
import type { AuthorizationResult } from '@host/types'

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
