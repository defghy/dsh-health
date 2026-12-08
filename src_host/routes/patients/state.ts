import { lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Patient } from '../../../types/health'
import { isMissing } from '../../utils/paths'
import type { GitHubRepository, PatientError } from '../../types'
import type { resumePatientWrite } from './journal'
import { validKey } from './utils'

export const patientFile = 'user.json'

export interface PatientState {
  repository: GitHubRepository
  journal: Awaited<ReturnType<typeof resumePatientWrite>>
  raw: string | null
  patients: Patient[]
}

export class PatientFailure extends Error {
  constructor(readonly code: PatientError) {
    super(code)
  }
}

export async function readPatientFile(repository: GitHubRepository) {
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

export function parsePatients(raw: string | null): Patient[] {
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
