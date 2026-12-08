import { getBinding } from '../../../binding'
import { withRepositoryLock } from '../../../utils/repository-lock'
import { repositorySync } from '../../../utils/repository-sync'
import type { AuthorizationResult } from '../../../types'
import { parseActionRequest } from '../../utils'
import { authorize } from './authorize'
import { disconnectAuthorization } from './disconnect'
import { getAuthorizationStatus } from './status'

type AuthorizationPayload = { action?: string; pat?: unknown; bindingId?: unknown }

export async function handleAuthorization(request: Request) {
  const payload = await parseActionRequest<AuthorizationPayload>(request)
  const result = await withRepositoryLock(async (): Promise<AuthorizationResult> => {
    try {
      switch (payload?.action) {
        case 'disconnect':
          return await disconnectAuthorization(payload.bindingId)
        case 'authorize':
          return await authorize(payload.pat)
        default:
          return await getAuthorizationStatus()
      }
    } catch {
      return { ok: false, error: 'storageUnavailable' }
    }
  }).catch((): AuthorizationResult => ({ ok: false, error: 'storageUnavailable' }))

  // Resume persisted jobs after authorization, while letting the repository route
  // independently report local checkout errors.
  if (result.ok && result.user) {
    void withRepositoryLock(async () => {
      const repository = await getBinding()
      if (repository) await repositorySync(repository)
    }).catch(() => undefined)
  }
  return Response.json(result)
}
