import { hostFailure } from '@host/utils/failure'
import ExifReader from 'exifreader'
import { getBinding } from '@host/binding'
import { repoQueue } from '@host/global'
import {
  MedicalFailure, activeMedicalBatch, medicalFileName, readMedicalState, saveMedicalFile, saveMedicalQueue,
} from '@host/medical/queue'
import { supportsMedicalFile } from '@host/medical/file-types'
import { wakeMedicalQueue } from '@host/medical/worker'
import type { GitHubRepository, MedicalError, MedicalFile, MedicalFileState, MedicalPreviewResult, MedicalUploadResult } from '@host/types'
import { PatientFailure, parsePatients, readPatientFile } from '@host/routes/patients/state'
import { selectedPatient } from '@host/routes/patients/utils'

export type MedicalUploadSubmission =
  | { ok: true; files: MedicalUploadResult[] }
  | { ok: false; error: MedicalError }

/** 读取上传表单；批量上传允许多个文件，单次上传只接收一个。 */
export async function parseUploadForm(request: Request, batch: boolean): Promise<FormDataEntryValue[] | null> {
  const form = await request.formData().catch(() => null)
  const files = form?.getAll('file') ?? []
  if (!form || [...form].length !== files.length || !files.length
      || (!batch && (files.length !== 1 || !validMedicalFile(files[0])))) {
    return null
  }
  return files
}

export function validMedicalFile(file: FormDataEntryValue): file is File {
  return typeof file !== 'string' && file.size > 0 && supportsMedicalFile(file)
}

export function medicalUploadError(error: unknown): MedicalError {
  return error instanceof MedicalFailure || error instanceof PatientFailure ? error.code : 'medicalUploadFailed'
}

async function uploadRepository() {
  const repository = await getBinding()
  if (!repository) throw new MedicalFailure('bindingChanged')
  if (!selectedPatient(repository, parsePatients(await readPatientFile(repository)))) {
    throw new MedicalFailure('medicalPatientRequired')
  }
  return repository
}

/** 预检和正式上传共用去重规则，允许重新提交失败的原件。 */
async function uploadState(repository: GitHubRepository) {
  const state = await readMedicalState(repository)
  const { queue, rawFiles } = state
  const active = activeMedicalBatch(queue, repository.id)
  function duplicateState(savedName: string) {
    const existing = rawFiles[savedName]?.state
    if (existing === 'succeeded' || active?.files.includes(savedName)) return existing ?? 'parsing'
    if (existing === 'queued' && queue.files.some(item => item.savedName === savedName && item.state === 'queued')) {
      return existing
    }
  }
  async function checkFile(file: FormDataEntryValue) {
    if (!validMedicalFile(file)) throw new MedicalFailure('medicalFileInvalid')
    const buffer = Buffer.from(await file.arrayBuffer())
    const savedName = medicalFileName(file, buffer)
    return { name: file.name, isImage: file.type.startsWith('image/'), buffer, savedName, duplicate: duplicateState(savedName) }
  }
  return { state, checkFile }
}

/** 仅预检，不保存原件或启动解析，保留原下标以区分不同子目录中的同名文件。 */
export function previewMedicalFiles(files: FormDataEntryValue[]): Promise<MedicalPreviewResult> {
  return repoQueue.add(async () => {
    const { checkFile } = await uploadState(await uploadRepository())
    const seen = new Set<string>()
    const result: MedicalPreviewResult = { ok: true, files: [], duplicates: 0, failed: 0 }
    for (const [index, file] of files.entries()) {
      try {
        const { name, savedName, duplicate } = await checkFile(file)
        if (seen.has(savedName) || duplicate) result.duplicates++
        else {
          seen.add(savedName)
          result.files.push({ name, index })
        }
      } catch (error) {
        if (!(error instanceof MedicalFailure)) throw error
        result.failed++
      }
    }
    return result
  })
}

export function submitMedicalFiles(files: FormDataEntryValue[]): Promise<MedicalUploadSubmission> {
  return repoQueue.add(async () => {
    const repository = await uploadRepository()
    return { ok: true, files: await uploadMedicalFiles(repository, files) } as const
  })
}

function readExifCreateDate(contents: Buffer) {
  try {
    const tags = ExifReader.load(contents, { expanded: true })
    const value = tags.exif?.DateTimeOriginal?.description
    if (!value || !/^\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) return
    const date = value.slice(0, 10).replaceAll(':', '-')
    const time = value.slice(11)
    const timestamp = `${date}T${time}`
    // 只校验日历和时间，保留相机记录的当地时间。
    if (new Date(timestamp + 'Z').toISOString().startsWith(timestamp)) return `${date} ${time}`
  } catch {
    // 不支持的图片或损坏的元数据不影响上传。
  }
}

/** 在同一仓库锁内登记一次选取的有效文件，然后唤醒解析。 */
async function uploadMedicalFiles(repository: GitHubRepository, files: FormDataEntryValue[]) {
  const { state, checkFile } = await uploadState(repository)
  const { queue, rawFiles } = state
  const pending: typeof queue.files = []
  const results: MedicalUploadResult[] = []
  for (const file of files) {
    try {
      const { name, isImage, buffer, savedName, duplicate } = await checkFile(file)
      if (duplicate) {
        results.push({ ok: true, duplicate: true, state: duplicate })
        continue
      }
      await saveMedicalFile(repository, savedName, buffer)
      let record = queue.files.find(item => item.savedName === savedName)
      if (record) {
        record.state = 'queued'
        delete record.batchId
      } else {
        record = { originalName: name, savedName, sequence: queue.files.length + 1, state: 'queued' }
        queue.files.push(record)
      }
      // 文件处理
      if (isImage) record.exifCreateDate ??= readExifCreateDate(buffer)
      pending.push(record)
      rawFiles[savedName] = { state: record.state, exifCreateDate: record.exifCreateDate }
      results.push({ ok: true, duplicate: false, state: record.state })
    } catch (error) {
      results.push(hostFailure(medicalUploadError(error), error))
    }
  }
  try {
    if (pending.length) await saveMedicalQueue(repository, state, pending)
  } finally {
    wakeMedicalQueue(repository)
  }
  return results
}

const rawFileExif = function(record: MedicalFile, file: File) {

}
