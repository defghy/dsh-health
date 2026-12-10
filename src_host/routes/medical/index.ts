import { getBinding } from '../../binding'
import { onInitCtx } from '../../global'
import { MedicalFailure, medicalFileName, readMedicalQueue, saveMedicalFile } from '../../medical/queue'
import { wakeMedicalQueue } from '../../medical/worker'
import type { MedicalStatusResult, MedicalUploadResult } from '../../types'
import { withRepositoryLock } from '../../utils/repository-lock'
import { PatientFailure, parsePatients, readPatientFile } from '../patients/state'
import { selectedPatient } from '../patients/utils'
import { parseActionRequest } from '../utils'

async function handleMedical(request: Request) {
  const action = new URL(request.url).searchParams.get('action')
  if (action === 'status') {
    const payload = await parseActionRequest<{ bindingId: string }>(request)
    return Response.json(await withRepositoryLock(async (): Promise<MedicalStatusResult> => {
      try {
        const repository = await getBinding()
        if (!repository || repository.id !== payload?.bindingId) return { ok: false, error: 'bindingChanged' }
        const current = selectedPatient(repository, parsePatients(await readPatientFile(repository)))
        const { files, batches } = await readMedicalQueue(repository)
        return {
          ok: true, bindingId: repository.id, current,
          files: files.map(({ originalName, sequence, state, batchId }) => ({ originalName, sequence, state, batchId })),
          batches: batches.filter(batch => batch.bindingId === repository.id)
            .map(({ id, sessionId, state, files }) => ({ id, sessionId, state, count: files.length })),
        }
      } catch (error) {
        return { ok: false, error: error instanceof PatientFailure ? error.code : 'medicalStatusFailed' }
      }
    }))
  }

  const form = action === 'upload' ? await request.formData().catch(() => null) : null
  const file = form?.get('file')
  const bindingId = form?.get('bindingId')
  if (!form || [...form].length !== 2 || typeof bindingId !== 'string' || !file || typeof file === 'string') {
    return Response.json({ ok: false, error: 'medicalFileInvalid' } satisfies MedicalUploadResult)
  }
  if (!file.size || !(file.type.startsWith('image/') || file.type === 'application/pdf')) {
    return Response.json({ ok: false, error: 'medicalFileInvalid' } satisfies MedicalUploadResult)
  }

  try {
    const contents = Buffer.from(await file.arrayBuffer())
    const savedName = medicalFileName(file, contents)
    const result = await withRepositoryLock(async (): Promise<MedicalUploadResult> => {
      const repository = await getBinding()
      if (!repository || bindingId !== repository.id) return { ok: false, error: 'bindingChanged' }
      if (!selectedPatient(repository, parsePatients(await readPatientFile(repository)))) {
        return { ok: false, error: 'medicalPatientRequired' }
      }
      const upload = await saveMedicalFile(repository, file, savedName, contents)
      wakeMedicalQueue(repository)
      return { ok: true, ...upload }
    })
    return Response.json(result)
  } catch (error) {
    return Response.json({
      ok: false, error: error instanceof MedicalFailure || error instanceof PatientFailure ? error.code : 'medicalUploadFailed',
    } satisfies MedicalUploadResult)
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
