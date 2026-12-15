import { createHash, randomUUID } from 'node:crypto'
import { link, lstat, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import type { Patient } from '@host/types'
import { validKey } from '@host/routes/patients/utils'
import { readLocalState, repositoryStatePath, writeAtomic } from '@host/store/repository'
import type { GitHubRepository, MedicalBatchState, MedicalError, MedicalFileState } from '@host/types'
import { isMissing, medicalQueuePath } from '@host/utils/paths'
import { sync } from '@host/utils/repository-sync'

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
  pendingRawFiles?: Record<string, MedicalFileState>
}

export function activeMedicalBatch(queue: MedicalQueue, bindingId: string) {
  return queue.batches.find(batch => batch.bindingId === bindingId
    && (batch.state === 'starting' || batch.state === 'running'))
}

type RawFiles = Record<string, { state: MedicalFileState, reason?: string }>
interface MedicalState {
  path: string
  queue: MedicalQueue
  rawFiles: RawFiles
}

const rawFilesName = 'rawfiles.json'
const fileStates: readonly MedicalFileState[] = ['queued', 'parsing', 'succeeded', 'failed']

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

/** 验证队列中的原件、批次和待同步状态。 */
function validateMedicalQueue(queue: MedicalQueue) {
  if (queue?.version !== 1 || !Array.isArray(queue.files) || !Array.isArray(queue.batches)) {
    throw new Error('Invalid Health parse queue')
  }
  const names = new Set<string>()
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
  if (queue.pendingRawFiles !== undefined && (!isRecord(queue.pendingRawFiles)
      || Object.entries(queue.pendingRawFiles).some(([name, state]) => !names.has(name) || !fileStates.includes(state)))) {
    throw new Error('Invalid Health pending raw file states')
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

async function readRawFiles(repository: GitHubRepository): Promise<RawFiles | undefined> {
  const index = await readLocalState<RawFiles>(join(repository.localProjectPath, rawFilesName))
  if (index === undefined) return
  if (!isRecord(index) || Object.entries(index).some(([name, entry]) => !safeName(name)
      || !isRecord(entry) || !fileStates.includes(entry.state)
      || Object.keys(entry).some(key => key !== 'state'
        && (key !== 'reason' || entry.state !== 'failed' || typeof entry.reason !== 'string')))) {
    throw new Error('Invalid Health raw file index')
  }
  return Object.assign(Object.create(null), index)
}

async function readQueue(path?: string): Promise<MedicalQueue> {
  const stored = path ? await readLocalState<MedicalQueue>(path) : undefined
  if (stored !== undefined) validateMedicalQueue(stored)
  return stored ?? { version: 1, files: [], batches: [] }
}

function applyPending(rawFiles: RawFiles, pending: Record<string, MedicalFileState>) {
  for (const [name, state] of Object.entries(pending)) {
    const previous = rawFiles[name]?.state
    if (previous !== 'succeeded' && (previous !== 'failed' || state === 'queued')) rawFiles[name] = { state }
  }
}

/** 状态查询只读现有文件，不创建目录或触发同步。 */
export async function readMedicalSnapshot(repository: GitHubRepository) {
  const path = await medicalQueuePath(repository.id).catch(error => {
    if (!isMissing(error)) throw error
    return undefined
  })
  const [queue, index] = await Promise.all([readQueue(path), readRawFiles(repository)])
  const rawFiles: RawFiles = index ?? Object.create(null)
  if (queue.pendingRawFiles) applyPending(rawFiles, queue.pendingRawFiles)
  for (const file of queue.files) rawFiles[file.savedName] ??= { state: file.state }
  return { queue, rawFiles }
}

/** 在仓库锁内补齐索引并恢复中断的同步交接。 */
export async function readMedicalState(repository: GitHubRepository): Promise<MedicalState> {
  const path = await medicalQueuePath(repository.id, true)
  const [queue, index] = await Promise.all([readQueue(path), readRawFiles(repository)])
  const rawFiles: RawFiles = index ?? Object.create(null)
  const state = { path, queue, rawFiles }
  const missing = queue.files.filter(file => !Object.hasOwn(rawFiles, file.savedName))
  if (!index || missing.length) {
    queue.pendingRawFiles = {
      ...Object.fromEntries(missing.map(file => [file.savedName, file.state])),
      ...queue.pendingRawFiles,
    }
    await writeAtomic(path, JSON.stringify(queue, null, 2))
  }
  await publishRawFiles(repository, state)
  return state
}

export async function saveMedicalQueue(repository: GitHubRepository, state: MedicalState, changed?: readonly MedicalFile[]) {
  const { path, queue } = state
  if (changed?.length) queue.pendingRawFiles = Object.fromEntries(changed.map(file => [file.savedName, file.state]))
  await writeAtomic(path, JSON.stringify(queue, null, 2))
  await publishRawFiles(repository, state)
}

/** 先落盘索引，再登记 Git 同步，交接完成后清除待同步状态。 */
async function publishRawFiles(repository: GitHubRepository, { path, queue, rawFiles }: MedicalState) {
  const pending = queue.pendingRawFiles
  const handoff = queue.batches.find(batch => batch.bindingId === repository.id && batch.syncPending)
  if (!pending && !handoff) return

  if (pending) {
    const root = repository.localProjectPath
    const temporaryDirectory = dirname(await repositoryStatePath(root, rawFilesName))
    // 保留已成功的结果，重新入队时清除旧的失败原因。
    const latest = await readRawFiles(repository) ?? Object.create(null)
    applyPending(latest, pending)
    await writeAtomic(join(root, rawFilesName), JSON.stringify(latest, null, 2) + '\n', { temporaryDirectory })
    Object.assign(rawFiles, latest)
  }
  await sync(repository, handoff?.id)
  if (handoff) delete handoff.syncPending
  delete queue.pendingRawFiles
  await writeAtomic(path, JSON.stringify(queue, null, 2))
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

/** 写入原件或认领一次中断上传留下的同名原件。 */
export async function saveMedicalFile(repository: GitHubRepository, savedName: string, contents: Buffer) {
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
}
