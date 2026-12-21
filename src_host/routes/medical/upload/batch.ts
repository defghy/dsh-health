import { hostFailure } from '@host/utils/failure'
import type { MedicalUploadBatchResult } from '@host/types'
import { medicalUploadError, parseUploadForm, previewMedicalFiles, submitMedicalFiles } from './utils'

/** 接收一次选取的多个原件，并汇总登记结果。 */
export async function uploadMedicalBatch(request: Request, action: 'preview-batch' | 'upload-batch') {
  const files = await parseUploadForm(request, true)
  if (!files) return Response.json({ ok: false, error: 'medicalFileInvalid' } satisfies MedicalUploadBatchResult)
  try {
    if (action === 'preview-batch') return Response.json(await previewMedicalFiles(files))
    const submission = await submitMedicalFiles(files)
    if (!submission.ok) return Response.json(submission)

    const summary: MedicalUploadBatchResult = { ok: true, uploaded: 0, duplicates: 0, failed: 0 }
    for (const file of submission.files) {
      if (!file.ok) summary.failed++
      else if (file.duplicate) summary.duplicates++
      else summary.uploaded++
    }
    return Response.json(summary)
  } catch (error) {
    return Response.json(hostFailure(medicalUploadError(error), error) satisfies MedicalUploadBatchResult)
  }
}
