import { createHash, randomUUID } from 'node:crypto'
import { link, lstat, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import type { Patient } from '../../types/health'
import { validKey } from '../routes/patients/utils'
import { readLocalState, repositoryStatePath, writeAtomic } from '../store/repository'
import type { GitHubRepository, MedicalBatchState, MedicalError, MedicalFileState } from '../types'
import { isMissing } from '../utils/paths'

interface MedicalFile {
  originalName: string
  savedName: string
  sequence: number
  state: MedicalFileState
  batchId?: string
}

export interface MedicalBatch {
  id: string
  bindingId: string
  files: string[]
  patient: Patient
  sessionId: string
  requestId: string
  state: MedicalBatchState
  terminal?: 'completed' | 'interrupted'
  syncPending?: boolean
}

export interface MedicalQueue {
  version: 1
  files: MedicalFile[]
  batches: MedicalBatch[]
}

export class MedicalFailure extends Error {
  constructor(readonly code: MedicalError) {
    super(code)
  }
}

function safeName(name: unknown): name is string {
  return typeof name === 'string' && !!name && !/[<>:"/\\|?*\x00-\x1f]|[. ]$/.test(name)
    && !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(name)
    && Buffer.byteLength(name) <= 255
}

export function medicalFileName(file: File, contents: Buffer) {
  if (!safeName(file.name)) throw new MedicalFailure('medicalFileInvalid')
  const extension = extname(file.name)
  const md5 = createHash('md5').update(contents).digest('hex')
  const stem = extension ? file.name.slice(0, -extension.length) : file.name
  const savedName = `${stem}_${md5}${extension}`
  if (!safeName(savedName)) throw new MedicalFailure('medicalFileInvalid')
  return savedName
}

export async function readMedicalQueue(repository: GitHubRepository): Promise<MedicalQueue> {
  const queue = await readLocalState<MedicalQueue>(join(repository.localProjectPath, 'parse.json'))
  if (queue === undefined) return { version: 1, files: [], batches: [] }
  if (queue?.version !== 1 || !Array.isArray(queue.files) || !Array.isArray(queue.batches)) {
    throw new Error('Invalid Health parse queue')
  }
  const names = new Set<string>()
  const fileStates = ['queued', 'parsing', 'succeeded', 'failed']
  const batchStates = ['starting', 'running', 'completed', 'interrupted']
  for (const [index, file] of queue.files.entries()) {
    if (!safeName(file?.originalName) || !safeName(file.savedName) || file.sequence !== index + 1
        || names.has(file.savedName) || !fileStates.includes(file.state)) throw new Error('Invalid Health parse file')
    names.add(file.savedName)
  }
  const ids = new Set<string>()
  for (const batch of queue.batches) {
    if (typeof batch?.id !== 'string' || ids.has(batch.id) || typeof batch.bindingId !== 'string'
        || !validKey(batch.patient?.key) || typeof batch.patient.name !== 'string' || typeof batch.sessionId !== 'string'
        || typeof batch.requestId !== 'string' || !Array.isArray(batch.files) || !batch.files.length
        || batch.files.some(name => !names.has(name)) || !batchStates.includes(batch.state)
        || (batch.terminal !== undefined && !['completed', 'interrupted'].includes(batch.terminal))) {
      throw new Error('Invalid Health parse batch')
    }
    ids.add(batch.id)
  }
  return queue
}

export async function saveMedicalQueue(repository: GitHubRepository, queue: MedicalQueue) {
  const statePath = await repositoryStatePath(repository.localProjectPath, 'parse')
  await writeAtomic(join(repository.localProjectPath, 'parse.json'), JSON.stringify(queue, null, 2), {
    temporaryDirectory: dirname(statePath),
  })
}

export async function rawDirectory(repository: GitHubRepository, create = false) {
  const path = join(repository.localProjectPath, 'raw')
  if (create) await mkdir(path, { recursive: true })
  try {
    if (!(await lstat(path)).isDirectory()) throw new Error('Invalid Health raw directory')
    return path
  } catch (error) {
    if (!isMissing(error) || create) throw error
    return undefined
  }
}

export async function saveMedicalFile(repository: GitHubRepository, file: File, savedName: string, contents: Buffer) {
  const queue = await readMedicalQueue(repository)
  const existing = queue.files.find(record => record.savedName === savedName)
  if (existing) return { duplicate: true, state: existing.state }

  const raw = await rawDirectory(repository, true)
  const target = join(raw, savedName)
  const temporary = await repositoryStatePath(repository.localProjectPath, `upload-${randomUUID()}.tmp`)
  try {
    await writeFile(temporary, contents, { flag: 'wx', mode: 0o600 })
    try {
      await link(temporary, target)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      // A previous Host may have exited after saving the original, before registering it.
      // Check the actual name as well as the bytes on case-insensitive file systems.
      if (!(await lstat(target)).isFile() || !(await readdir(raw)).includes(savedName)
          || !(await readFile(target)).equals(contents)) throw new MedicalFailure('medicalFileConflict')
    }
  } finally {
    await rm(temporary, { force: true })
  }

  queue.files.push({ originalName: file.name, savedName, sequence: queue.files.length + 1, state: 'queued' })
  await saveMedicalQueue(repository, queue)
  return { duplicate: false, state: 'queued' as const }
}
