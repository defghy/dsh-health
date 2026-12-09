import { fixedRepositoryName, RepositoryFailure } from '../../../api-github'
import { getVerifiedUser } from '../../../binding'
import { withRepositoryLock } from '../../../utils/repository-lock'
import type { RepositoryRequest, RepositoryResult } from '../../../types'
import { parseActionRequest } from '../../utils'
import { createRepository } from './create'
import { disconnectRepository } from './disconnect'
import { downloadRepository } from './download'
import { findRepository } from './find'
import { retryRepositoryCleanup } from './retryCleanup'
import { getRepositoryStatus } from './status'

export async function handleRepository(request: Request) {
  const payload = await parseActionRequest<RepositoryRequest>(request)
  if (payload?.action === 'disconnect') {
    const result = await disconnectRepository(payload.bindingId)
      .catch((): RepositoryResult => ({ ok: false, error: 'repoLocalError' }))
    return Response.json(result)
  }
  const result = await withRepositoryLock(async (): Promise<RepositoryResult> => {
    try {
      if (payload?.action === 'retryCleanup') return await retryRepositoryCleanup()

      const user = getVerifiedUser()
      if (!user) return { ok: false, error: 'invalidPat' }
      const fullName = fixedRepositoryName(user.login)
      switch (payload?.action) {
        case 'status':
          return await getRepositoryStatus()
        case 'find':
          return await findRepository(fullName)
        case 'download':
          return await downloadRepository(fullName, payload.fullName)
        case 'create':
          return await createRepository(fullName, payload.fullName)
        default:
          return { ok: false, error: 'repoInvalid' }
      }
    } catch (error) {
      return { ok: false, error: error instanceof RepositoryFailure ? error.error : 'repoLocalError' }
    }
  })
  return Response.json(result)
}
