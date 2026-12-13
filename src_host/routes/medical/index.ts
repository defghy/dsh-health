import { onInitCtx, repoQueue } from '@host/global'
import type { MedicalUploadResult } from '@host/types'
import { parseActionRequest } from '@host/routes/utils'
import { getMedicalStatus } from './status'
import { uploadMedicalBatch } from './upload/batch'
import { uploadMedicalFile } from './upload/single'

/** 按 action 分发资料状态查询与原件上传。 */
async function handleMedical(request: Request) {
  const action = new URL(request.url).searchParams.get('action')
  switch (action) {
    case 'status': {
      const payload = await parseActionRequest<{ bindingId: string }>(request)
      return Response.json(await repoQueue.add(() => getMedicalStatus(payload?.bindingId)))
    }
    case 'upload':
      return uploadMedicalFile(request)
    case 'upload-batch':
      return uploadMedicalBatch(request)
    default:
      return Response.json({ ok: false, error: 'medicalFileInvalid' } satisfies MedicalUploadResult)
  }
}

onInitCtx(ctx => {
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/dsh-health/medical',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: handleMedical,
  }), 'health: medical upload route')
})
