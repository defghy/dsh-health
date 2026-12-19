import { disconnectBinding } from '@host/binding'
import { withMedicalQueuePaused } from '@host/medical/worker'
import type { AuthorizationResult } from '@host/types'

export function disconnectAuthorization() {
  return withMedicalQueuePaused<AuthorizationResult>(async () => ({
    async run() {
      const cleanup = await disconnectBinding(true)
      return { ok: true, login: null, user: null, cleanup }
    },
  }))
}
