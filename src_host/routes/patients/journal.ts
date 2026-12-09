import { createHash } from 'node:crypto'
import { lstat, rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Patient } from '../../../types/health'
import { sync } from '../../api-github'
import { normalizeManagedDirectory } from '../../binding'
import { isMissing } from '../../utils/paths'
import { compareIndex, readBranch } from '../../utils/repository-tree'
import { getGitHubSettings, saveGitHubSettings } from '../../store/github'
import { readLocalState, repositoryStatePath, writeAtomic } from '../../store/repository'
import type { GitHubRepository, PatientRequest } from '../../types'
import { PatientFailure, patientFile, readPatientFile } from './state'
import type { PatientState } from './state'
import { validKey } from './utils'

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

export function patientMutation(journal: PatientState['journal'], operation: Mutation) {
  const { action, operationId, key } = operation
  if (typeof operationId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(operationId)) {
    throw new PatientFailure('operationInvalid')
  }
  if (!validKey(key)) throw new PatientFailure('patientKeyInvalid')
  const name = action === 'delete' ? undefined : typeof operation.name === 'string' ? operation.name.trim() : ''
  if (name === '') throw new PatientFailure('patientNameInvalid')

  const id = createHash('sha256').update(operationId).digest('hex')
  const fingerprint = JSON.stringify([action, key, name])
  const completed = Object.hasOwn(journal.state.receipts, id)
  if (completed && journal.state.receipts[id] !== fingerprint) throw new PatientFailure('operationInvalid')
  return { key, name, id, fingerprint, completed }
}

export async function writePatients(
  { repository, journal, raw: before, patients }: PatientState,
  operation: Mutation,
  update: (patients: Patient[], key: string, name: string) => Patient[],
) {
  const { key, name, id, fingerprint, completed } = patientMutation(journal, operation)
  if (completed) return patients

  const updated = update(patients, key, name)

  const deletedKey = operation.action === 'delete' ? key : undefined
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

export async function inspectPatientDirectory(repository: GitHubRepository, key: string) {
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
