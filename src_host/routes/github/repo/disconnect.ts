import { disconnectBinding, getVerifiedUser } from '@host/binding'
import { withMedicalQueuePaused } from '@host/medical/worker'
import type { RepositoryResult } from '@host/types'

export function disconnectRepository() {
  return withMedicalQueuePaused<RepositoryResult>(async () => ({
    pause: !!getVerifiedUser(),
    async run() {
      if (!getVerifiedUser()) return { ok: false, error: 'invalidPat' }
      return { ok: true, action: 'disconnect', cleanup: await disconnectBinding(false) }
    },
  }))
}
