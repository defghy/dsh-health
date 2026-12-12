import { disconnectBinding, getVerifiedUser, matchesBinding } from '@host/binding'
import { withMedicalQueuePaused } from '@host/medical/worker'
import type { RepositoryResult } from '@host/types'

export function disconnectRepository(bindingId: unknown) {
  return withMedicalQueuePaused<RepositoryResult>(async () => {
    const valid = matchesBinding(bindingId)
    return {
      pause: valid && !!getVerifiedUser(),
      async run(scope) {
        if (!valid || !matchesBinding(scope)) return { ok: false, error: 'bindingChanged' }
        if (!getVerifiedUser()) return { ok: false, error: 'invalidPat' }
        return { ok: true, action: 'disconnect', cleanup: await disconnectBinding(false) }
      },
    }
  })
}
