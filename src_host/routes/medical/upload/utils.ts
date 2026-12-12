import { getBinding } from '@host/binding'
import { repoQueue } from '@host/global'
import {
  MedicalFailure, medicalFileName, readMedicalState, saveMedicalFile, saveMedicalQueue,
} from '@host/medical/queue'
import { wakeMedicalQueue } from '@host/medical/worker'
import type { GitHubRepository, MedicalError, MedicalUploadResult } from '@host/types'
import { PatientFailure, parsePatients, readPatientFile } from '@host/routes/patients/state'
import { selectedPatient } from '@host/routes/patients/utils'

export interface MedicalUploadForm {
  bindingId: string
  files: FormDataEntryValue[]
}

export type MedicalUploadSubmission =
  | { ok: true; files: MedicalUploadResult[] }
  | { ok: false; error: MedicalError }

/** 读取上传表单；批量上传允许多个文件，单次上传只接收一个。 */
export async function parseUploadForm(request: Request, batch: boolean): Promise<MedicalUploadForm | null> {
  const form = await request.formData().catch(() => null)
  const files = form?.getAll('file') ?? []
  const bindingId = form?.get('bindingId')
  if (!form || [...form].length !== files.length + 1 || typeof bindingId !== 'string' || !files.length
      || (!batch && (files.length !== 1 || !validMedicalFile(files[0])))) {
    return null
  }
  return { bindingId, files }
}

export function validMedicalFile(file: FormDataEntryValue): file is File {
  return typeof file !== 'string' && file.size > 0 && (file.type.startsWith('image/') || file.type === 'application/pdf')
}

export function medicalUploadError(error: unknown): MedicalError {
  return error instanceof MedicalFailure || error instanceof PatientFailure ? error.code : 'medicalUploadFailed'
}

/** 在仓库锁内校验绑定与患者，然后登记本次选取的文件。 */
export function submitMedicalFiles(bindingId: string, files: FormDataEntryValue[]): Promise<MedicalUploadSubmission> {
  return repoQueue.add(async () => {
    const repository = await getBinding()
    if (!repository || bindingId !== repository.id) return { ok: false, error: 'bindingChanged' } as const
    if (!selectedPatient(repository, parsePatients(await readPatientFile(repository)))) {
      return { ok: false, error: 'medicalPatientRequired' } as const
    }
    return { ok: true, files: await uploadMedicalFiles(repository, files) } as const
  })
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
      results.push({ ok: false, error: medicalUploadError(error) })
    }
  }
  try {
    if (pending.length) await saveMedicalQueue(repository, state, pending)
  } finally {
    wakeMedicalQueue(repository)
  }
  return results
}
