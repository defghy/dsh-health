import { onInitCtx } from '@host/global'
import type { MedicalUploadResult } from '@host/types'
import { changeSelfReport, startSelfSession } from './self-report'
import { getReports } from './reports'
import { getMedicalStatus } from './status'
import { uploadMedicalBatch } from './upload/batch'
import { uploadMedicalFile } from './upload/single'

/** 按 action 分发报告读取、资料状态查询与原件上传。 */
async function handleMedical(request: Request) {
  const action = new URL(request.url).searchParams.get('action')
  switch (action) {
    case 'start-self':
      return Response.json(await startSelfSession(request))
    case 'save-self':
    case 'delete-self':
      return Response.json(await changeSelfReport(request))
    case 'reports':
      return Response.json(await getReports())
    case 'status':
      return Response.json(await getMedicalStatus())
    case 'upload':
      return uploadMedicalFile(request)
    case 'preview-batch':
    case 'upload-batch':
      return uploadMedicalBatch(request, action)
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
