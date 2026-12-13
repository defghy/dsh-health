import { wakeMedicalQueue } from '@host/medical/worker'
import { getBinding } from '@host/binding'
import { repoQueue } from '@host/global'
import { repositorySync } from '@host/utils/repository-sync'
import type { AuthorizationResult } from '@host/types'
import { parseActionRequest } from '@host/routes/utils'
import { authorize } from './authorize'
import { disconnectAuthorization } from './disconnect'
import { getAuthorizationStatus } from './status'

type AuthorizationPayload = { action?: string; pat?: unknown; bindingId?: unknown }

export async function handleAuthorization(request: Request) {
  const payload = await parseActionRequest<AuthorizationPayload>(request)
  const result = await (payload?.action === 'disconnect'
    ? disconnectAuthorization(payload.bindingId)
    : repoQueue.add(() => payload?.action === 'authorize' ? authorize(payload.pat) : getAuthorizationStatus())
  ).catch((): AuthorizationResult => ({ ok: false, error: 'storageUnavailable' }))

  // Resume persisted jobs after authorization, while letting the repository route
  // independently report local checkout errors.
  if (result.ok && result.user) {
    void repoQueue.add(async () => {
      const repository = await getBinding()
      if (repository) {
        await repositorySync(repository)
        wakeMedicalQueue(repository)
      }
    }).catch(() => undefined)
  }
  return Response.json(result)
}
