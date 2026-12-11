import { getBinding } from '../../binding'
import { onInitCtx } from '../../global'
import { MedicalFailure, medicalFileName, readMedicalState, saveMedicalFile, saveMedicalQueue } from '../../medical/queue'
import { wakeMedicalQueue } from '../../medical/worker'
import type { GitHubRepository, MedicalStatusResult, MedicalUploadBatchResult, MedicalUploadResult } from '../../types'
import { withRepositoryLock } from '../../utils/repository-lock'
import { PatientFailure, parsePatients, readPatientFile } from '../patients/state'
import { selectedPatient } from '../patients/utils'
import { parseActionRequest } from '../utils'

/** 返回资料处理状态，或接收本次选取的原件。 */
async function handleMedical(request: Request) {
  const action = new URL(request.url).searchParams.get('action')
  if (action === 'status') {
    const payload = await parseActionRequest<{ bindingId: string }>(request)
    return Response.json(await withRepositoryLock(async (): Promise<MedicalStatusResult> => {
      try {
        const repository = await getBinding()
        if (!repository || repository.id !== payload?.bindingId) return { ok: false, error: 'bindingChanged' }
        const current = selectedPatient(repository, parsePatients(await readPatientFile(repository)))
        const { queue, rawFiles } = await readMedicalState(repository)
        const counts = { queued: 0, parsing: 0, succeeded: 0, failed: 0 }
        for (const file of Object.values(rawFiles)) counts[file.state]++
        return {
          ok: true, bindingId: repository.id, current, counts,
          batches: queue.batches.filter(batch => batch.bindingId === repository.id)
            .map(({ id, sessionId, state, files }) => ({ id, sessionId, state, count: files.length })),
        }
      } catch (error) {
        return { ok: false, error: error instanceof PatientFailure ? error.code : 'medicalStatusFailed' }
      }
    }))
  }

  const batch = action === 'upload-batch'
  const form = action === 'upload' || batch ? await request.formData().catch(() => null) : null
  const files = form?.getAll('file') ?? []
  const bindingId = form?.get('bindingId')
  if (!form || [...form].length !== files.length + 1 || typeof bindingId !== 'string' || !files.length
      || (!batch && (files.length !== 1 || !validMedicalFile(files[0])))) {
    return Response.json({ ok: false, error: 'medicalFileInvalid' } satisfies MedicalUploadResult)
  }

  try {
    const result = await withRepositoryLock(async () => {
      const repository = await getBinding()
      if (!repository || bindingId !== repository.id) return { ok: false, error: 'bindingChanged' } as const
      if (!selectedPatient(repository, parsePatients(await readPatientFile(repository)))) {
        return { ok: false, error: 'medicalPatientRequired' } as const
      }
      return { ok: true, files: await uploadMedicalFiles(repository, files) } as const
    })
    if (!result.ok) return Response.json(result)
    if (!batch) return Response.json(result.files[0])

    const summary: MedicalUploadBatchResult = { ok: true, uploaded: 0, duplicates: 0, failed: 0 }
    for (const file of result.files) {
      if (!file.ok) summary.failed++
      else if (file.duplicate) summary.duplicates++
      else summary.uploaded++
    }
    return Response.json(summary)
  } catch (error) {
    return Response.json({
      ok: false, error: error instanceof MedicalFailure || error instanceof PatientFailure ? error.code : 'medicalUploadFailed',
    } satisfies MedicalUploadResult)
  }
}

function validMedicalFile(file: FormDataEntryValue): file is File {
  return typeof file !== 'string' && file.size > 0 && (file.type.startsWith('image/') || file.type === 'application/pdf')
}

/** 在同一仓库锁内登记一次选取的有效文件，然后唤醒解析。 */
async function uploadMedicalFiles(repository: GitHubRepository, files: FormDataEntryValue[]) {
  const state = await readMedicalState(repository)
  const { queue, rawFiles } = state
  const pending: typeof queue.files = []
  const results: MedicalUploadResult[] = []
  for (const file of files) {
    try {
      if (!validMedicalFile(file)) throw new MedicalFailure('medicalFileInvalid')
      const contents = Buffer.from(await file.arrayBuffer())
      const savedName = medicalFileName(file, contents)
      const existing = rawFiles[savedName]
      if (existing) {
        results.push({ ok: true, duplicate: true, state: existing.state })
        continue
      }
      await saveMedicalFile(repository, savedName, contents)
      const record = { originalName: file.name, savedName, sequence: queue.files.length + 1, state: 'queued' as const }
      queue.files.push(record)
      pending.push(record)
      rawFiles[savedName] = { state: record.state }
      results.push({ ok: true, duplicate: false, state: record.state })
    } catch (error) {
      results.push({ ok: false, error: error instanceof MedicalFailure ? error.code : 'medicalUploadFailed' })
    }
  }
  try {
    if (pending.length) await saveMedicalQueue(repository, state, pending)
  } finally {
    wakeMedicalQueue(repository)
  }
  return results
}

onInitCtx(ctx => {
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/dsh-health/medical',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: handleMedical,
  }), 'health: medical upload route')
})
