import { createHash } from 'node:crypto'
import { lstat, readFile, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Patient } from '../types/health'
import { sync } from './api-github'
import { getBinding, normalizeManagedDirectory } from './binding'
import { withRepositoryLock } from './operations'
import { isMissing } from './paths'
import { compareIndex, readBranch } from './repository-tree'
import { getGitHubSettings, saveGitHubSettings } from './store/github'
import { readLocalState, repositoryStatePath, writeAtomic } from './store/repository'
import type { GitHubRepository, PatientError, PatientRequest, PatientResult } from './types'

const patientKeyPattern = /^[a-z][a-z0-9_-]*$/
const patientFile = 'user.json'
type Mutation = Extract<PatientRequest, { operationId: string }>
interface PendingOperation {
  id: string
  fingerprint: string
  before: string | null
  after: string
  deletedKey?: string
  directory?: { ino: number; dev: number }
}
interface PatientOperations {
  receipts: Record<string, string>
  pending?: PendingOperation
}

class PatientFailure extends Error {
  constructor(readonly code: PatientError) {
    super(code)
  }
}

async function readPatientFile(repository: GitHubRepository) {
  const path = join(repository.localProjectPath, patientFile)
  try {
    if (!(await lstat(path)).isFile()) throw new PatientFailure('patientFileInvalid')
    return await readFile(path, 'utf8')
  } catch (error) {
    if (isMissing(error)) return null
    if (error instanceof PatientFailure) throw error
    throw new PatientFailure('patientReadFailed')
  }
}

function parsePatients(raw: string | null): Patient[] {
  if (raw === null) return []
  try {
    const records: unknown = JSON.parse(raw)
    if (!Array.isArray(records)) throw new Error('Expected an array')
    const keys = new Set<string>()
    return records.map(record => {
      if (typeof record?.name !== 'string' || !record.name.trim() || !validKey(record.key) || keys.has(record.key)) {
        throw new Error('Invalid patient')
      }
      keys.add(record.key)
      return record
    })
  } catch {
    throw new PatientFailure('patientFileInvalid')
  }
}

function validKey(key: unknown): key is string {
  return typeof key === 'string' && patientKeyPattern.test(key)
}

function selectedPatient(repository: GitHubRepository, patients: Patient[]) {
  const { selection } = getGitHubSettings()
  if (selection?.bindingId !== repository.id) return null
  return patients.find(patient => patient.key === selection.key) ?? null
}

export async function getCurrentPatient(): Promise<Patient | null> {
  return withRepositoryLock(async () => {
    const repository = await getBinding()
    if (!repository) return null
    await resumePatientWrite(repository)
    return selectedPatient(repository, parsePatients(await readPatientFile(repository)))
  })
}

export async function patientAction(payload: PatientRequest & { bindingId?: string }): Promise<PatientResult> {
  return withRepositoryLock(async () => {
    try {
      const repository = await getBinding()
      if (!repository) throw new PatientFailure('bindingChanged')
      const reading = payload?.action === 'list' || payload?.action === 'current'
      if (payload?.bindingId !== repository.id && !(reading && payload.bindingId === undefined)) {
        throw new PatientFailure('bindingChanged')
      }
      const journal = await resumePatientWrite(repository)
      const raw = await readPatientFile(repository)
      let patients = parsePatients(raw)

      switch (payload.action) {
        case 'list':
        case 'current':
          break
        case 'select':
          if (!validKey(payload.key)) throw new PatientFailure('patientKeyInvalid')
          if (!patients.some(patient => patient.key === payload.key)) throw new PatientFailure('patientMissing')
          await saveGitHubSettings({ selection: { bindingId: repository.id, key: payload.key } })
          break
        case 'add':
        case 'rename':
        case 'delete':
          patients = await mutatePatients(repository, journal, payload, raw, patients)
          break
        default:
          throw new PatientFailure('operationInvalid')
      }
      return { ok: true, bindingId: repository.id, patients, current: selectedPatient(repository, patients) }
    } catch (error) {
      return { ok: false, error: error instanceof PatientFailure ? error.code : 'patientWriteFailed' }
    }
  })
}

async function mutatePatients(
  repository: GitHubRepository,
  journal: Awaited<ReturnType<typeof resumePatientWrite>>,
  operation: Mutation,
  before: string | null,
  patients: Patient[],
) {
  const { action, operationId, key } = operation
  if (typeof operationId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(operationId)) {
    throw new PatientFailure('operationInvalid')
  }
  if (!validKey(key)) throw new PatientFailure('patientKeyInvalid')
  const name = action === 'delete' ? undefined : typeof operation.name === 'string' ? operation.name.trim() : ''
  if (name === '') throw new PatientFailure('patientNameInvalid')

  const id = createHash('sha256').update(operationId).digest('hex')
  const fingerprint = JSON.stringify([action, key, name])
  if (Object.hasOwn(journal.state.receipts, id)) {
    if (journal.state.receipts[id] !== fingerprint) throw new PatientFailure('operationInvalid')
    return patients
  }

  const exists = patients.some(patient => patient.key === key)
  if (action === 'add' && exists) throw new PatientFailure('patientKeyExists')
  if (action !== 'add' && !exists) throw new PatientFailure('patientMissing')

  let updated: Patient[]
  if (action === 'add') updated = [...patients, { name, key }]
  else if (action === 'rename') updated = patients.map(patient => patient.key === key ? { ...patient, name } : patient)
  else updated = patients.filter(patient => patient.key !== key)

  const deletedKey = action === 'delete' ? key : undefined
  const scope = deletedKey ? [patientFile, `users/${key}`] : [patientFile]
  const dir = repository.localProjectPath
  const base = await readBranch(dir, repository.branch)
  if ((await compareIndex(dir, base, scope)).some(entry => !entry.unchanged)) throw new PatientFailure('patientConflict')
  const directory = deletedKey ? await inspectPatientDirectory(repository, deletedKey) : undefined
  const pending = { id, fingerprint, before, after: `${JSON.stringify(updated, null, 2)}\n`, deletedKey, directory }
  await writeAtomic(journal.path, JSON.stringify({ ...journal.state, pending }))
  await finishPatientWrite(repository, journal.path, journal.state, pending)
  return updated
}

export async function resumePatientWrite(repository: GitHubRepository) {
  const path = await repositoryStatePath(repository.localProjectPath, 'patients.json')
  const state = await readLocalState<PatientOperations>(path) ?? { receipts: {} }
  if (state.pending) await finishPatientWrite(repository, path, state, state.pending)
  return { path, state }
}

async function inspectPatientDirectory(repository: GitHubRepository, key: string) {
  if (!validKey(key)) throw new PatientFailure('patientKeyInvalid')
  await normalizeManagedDirectory(repository.localProjectPath)
  const users = join(repository.localProjectPath, 'users')
  try {
    if (!(await lstat(users)).isDirectory()) throw new PatientFailure('patientPathInvalid')
    const target = await lstat(join(users, key))
    if (!target.isDirectory()) throw new PatientFailure('patientPathInvalid')
    return { ino: target.ino, dev: target.dev }
  } catch (error) {
    if (isMissing(error)) return undefined
    throw error
  }
}

async function finishPatientWrite(repository: GitHubRepository, path: string, state: PatientOperations, pending: PendingOperation) {
  const dir = repository.localProjectPath
  const current = await readPatientFile(repository)
  if (current !== pending.before && current !== pending.after) throw new PatientFailure('patientConflict')

  const key = pending.deletedKey
  const trash = key ? await repositoryStatePath(dir, `delete-${pending.id}`) : undefined
  if (key) {
    const directory = await inspectPatientDirectory(repository, key)
    if (directory) {
      if (!pending.directory || directory.ino !== pending.directory.ino || directory.dev !== pending.directory.dev) {
        throw new PatientFailure('patientPathInvalid')
      }
      await rename(join(dir, 'users', key), trash)
    }
  }

  if (current !== pending.after) await writeAtomic(join(dir, patientFile), pending.after, { temporaryDirectory: dirname(path) })
  if (await readPatientFile(repository) !== pending.after) throw new PatientFailure('patientConflict')
  if (key) {
    await rm(trash, { recursive: true, force: true, maxRetries: 3 })
    const { selection } = getGitHubSettings()
    if (selection?.bindingId === repository.id && selection.key === key) await saveGitHubSettings({ selection: null })
    await sync(repository, { [patientFile]: 'file', [`users/${key}`]: 'delete' })
  } else {
    await sync(repository, { [patientFile]: 'file' })
  }

  state.receipts[pending.id] = pending.fingerprint
  state.pending = undefined
  await writeAtomic(path, JSON.stringify(state))
}
