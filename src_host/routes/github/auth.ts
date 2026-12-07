import { checkAuthorization, disconnectBinding, matchesBinding, getBinding } from '../../binding'
import { withRepositoryLock } from '../../operations'
import { repositorySync } from '../../repository-sync'
import { getGitHubSettings } from '../../store/github'
import type { AuthorizationResult } from '../../types'
import { parseReqQuery } from '../utils'

type AuthorizationPayload = { action?: string; pat?: unknown; bindingId?: unknown }

export async function handleAuthorization(request: Request) {
  const payload = await parseReqQuery<AuthorizationPayload>(request)
  const result = await withRepositoryLock(async (): Promise<AuthorizationResult> => {
    try {
      if (payload?.action === 'disconnect') {
        if (!matchesBinding(payload.bindingId)) return { ok: false, error: 'bindingChanged' }
        const cleanup = await disconnectBinding(true)
        return { ok: true, login: null, user: null, cleanup }
      }
      const result = await (payload?.action === 'authorize'
        ? checkAuthorization(typeof payload.pat === 'string' ? payload.pat.trim() : '')
        : checkAuthorization())
      return result.ok ? { ...result, disconnectBindingId: getGitHubSettings().binding?.id ?? null } : result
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
