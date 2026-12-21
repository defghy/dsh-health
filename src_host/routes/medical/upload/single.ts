import { hostFailure } from '@host/utils/failure'
import type { MedicalUploadResult } from '@host/types'
import { medicalUploadError, parseUploadForm, submitMedicalFiles } from './utils'

/** 接收本次选取的单个原件。 */
export async function uploadMedicalFile(request: Request) {
  const files = await parseUploadForm(request, false)
  if (!files) return Response.json({ ok: false, error: 'medicalFileInvalid' } satisfies MedicalUploadResult)
  try {
    const submission = await submitMedicalFiles(files)
    if (!submission.ok) return Response.json(submission)
    return Response.json(submission.files[0])
  } catch (error) {
    return Response.json(hostFailure(medicalUploadError(error), error) satisfies MedicalUploadResult)
  }
}
