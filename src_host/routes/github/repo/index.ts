import { hostFailure } from '@host/utils/failure'
import { fixedRepositoryName, RepositoryFailure } from '@host/api-github'
import { getVerifiedUser } from '@host/binding'
import { repoQueue } from '@host/global'
import type { DownloadPayload, RepositoryRequest, RepositoryResult } from '@host/types'
import { parseActionRequest } from '@host/routes/utils'
import { createRepository } from './create'
import { disconnectRepository } from './disconnect'
import { downloadRepository } from './download'
import { findRepository } from './find'
import { retryRepositoryCleanup } from './retryCleanup'
import { getRepositoryStatus } from './status'

export async function handleRepository(request: Request) {
  const payload = await parseActionRequest<RepositoryRequest>(request)
  if (payload?.action === 'disconnect') {
    const result = await disconnectRepository()
      .catch(error => hostFailure('repoLocalError', error))
    return Response.json(result)
  }
  if (payload?.action === 'download') return streamDownload(payload)
  return Response.json(await runRepositoryAction(payload))
}

// 每次下载独立发送进度，最后一行返回绑定结果。页面关闭后仍允许绑定完成。
function streamDownload(payload: DownloadPayload) {
  const encoder = new TextEncoder()
  let cancelled = false
  const body = new ReadableStream({
    async start(controller) {
      const send = (data: unknown) => {
        if (!cancelled) controller.enqueue(encoder.encode(JSON.stringify(data) + '\n'))
      }
      const result = await runRepositoryAction({ ...payload, onProgress: progress => send({ progress }) })
      send({ result })
      if (!cancelled) controller.close()
    },
    cancel() { cancelled = true },
  })
  return new Response(body, { headers: { 'Content-Type': 'application/x-ndjson' } })
}

function runRepositoryAction(payload: RepositoryRequest | null) {
  return repoQueue.add(async (): Promise<RepositoryResult> => {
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
          return await downloadRepository(fullName, payload)
        case 'create':
          return await createRepository(fullName, payload.fullName)
        default:
          return { ok: false, error: 'repoInvalid' }
      }
    } catch (error) {
      if (error instanceof RepositoryFailure) return { ...hostFailure(error.error, error), detail: error.detail }
      return hostFailure('repoLocalError', error)
    }
  })
}
