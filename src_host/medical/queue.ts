import { createHash, randomUUID } from 'node:crypto'
import { link, lstat, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import { readLocalState, repositoryStatePath, writeAtomic } from '@host/store/repository'
import type { GitHubRepository, MedicalBatchState, MedicalError, MedicalFile, MedicalFileState, Patient } from '@host/types'
import { isMissing, medicalQueuePath } from '@host/utils/paths'
import { sync } from '@host/utils/repository-sync'

export interface MedicalBatch {
  id: string
  bindingId: string
  files: string[]
  patient: Patient
  sessionId: string
  requestId: string
  state: MedicalBatchState
  terminal?: 'completed' | 'interrupted'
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

type RawFiles = Record<string, { state: MedicalFileState, reason?: string, exifCreateDate?: string }>
interface MedicalState {
  path: string
  queue: MedicalQueue
  rawFiles: RawFiles
}

const rawFilesName = 'rawfiles.json'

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

async function readRawFiles(repository: GitHubRepository): Promise<RawFiles | undefined> {
  const index = await readLocalState<RawFiles>(join(repository.localProjectPath, rawFilesName))
  if (index === undefined) return
  if (!index || typeof index !== 'object' || Array.isArray(index) || !Object.keys(index).every(safeName)) {
    throw new Error('Invalid Health raw file index')
  }
  return Object.assign(Object.create(null), index)
}

async function readQueue(path?: string): Promise<MedicalQueue> {
  const stored = path ? await readLocalState<MedicalQueue>(path) : undefined
  if (stored === undefined) return { version: 1, files: [], batches: [] }
  if (stored?.version !== 1 || !Array.isArray(stored.files) || !Array.isArray(stored.batches)) {
    throw new Error('Invalid Health parse queue')
  }
  return stored
}

function applyPending(rawFiles: RawFiles, queue: MedicalQueue) {
  for (const { savedName, exifCreateDate } of queue.files) {
    const state = queue.pendingRawFiles[savedName]
    if (!state) continue
    const previous = rawFiles[savedName]
    if (previous?.state !== 'succeeded' && (previous?.state !== 'failed' || state === 'queued')) {
      rawFiles[savedName] = { state, exifCreateDate: exifCreateDate ?? previous?.exifCreateDate }
    }
  }
}

export async function readMedicalQueue(bindingId: string) {
  const path = await medicalQueuePath(bindingId).catch(error => {
    if (!isMissing(error)) throw error
    return undefined
  })
  return readQueue(path)
}

/** 状态查询只读现有文件，不创建目录或触发同步。 */
export async function readMedicalSnapshot(repository: GitHubRepository) {
  const [queue, index] = await Promise.all([readMedicalQueue(repository.id), readRawFiles(repository)])
  const rawFiles: RawFiles = index ?? Object.create(null)
  if (queue.pendingRawFiles) applyPending(rawFiles, queue)
  for (const file of queue.files) rawFiles[file.savedName] ??= { state: file.state, exifCreateDate: file.exifCreateDate }
  return { queue, rawFiles }
}

/** 在仓库锁内补齐索引并恢复中断的索引写入。 */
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

/** 先落盘索引，再触发 Git 同步。 */
async function publishRawFiles(repository: GitHubRepository, { path, queue, rawFiles }: MedicalState) {
  if (!queue.pendingRawFiles) return
  const root = repository.localProjectPath
  const temporaryDirectory = dirname(await repositoryStatePath(root, rawFilesName))
  // 保留已成功的结果，重新入队时清除旧的失败原因。
  const latest = await readRawFiles(repository) ?? Object.create(null)
  applyPending(latest, queue)
  await writeAtomic(join(root, rawFilesName), JSON.stringify(latest, null, 2) + '\n', { temporaryDirectory })
  Object.assign(rawFiles, latest)
  await sync(repository)
  delete queue.pendingRawFiles
  await writeAtomic(path, JSON.stringify(queue, null, 2))
}

/** 写入原件或认领一次中断上传留下的同名原件。 */
export async function saveMedicalFile(repository: GitHubRepository, savedName: string, contents: Buffer) {
  const raw = join(repository.localProjectPath, 'raw')
  await mkdir(raw, { recursive: true })
  if (!(await lstat(raw)).isDirectory()) throw new Error('Invalid Health raw directory')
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
