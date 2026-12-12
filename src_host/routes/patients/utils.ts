import type { Patient } from '@host/types'
import { getGitHubSettings } from '@host/store/github'
import type { GitHubRepository, PatientResult } from '@host/types'

const patientKeyPattern = /^[a-z][a-z0-9_-]*$/

export function validKey(key: unknown): key is string {
  return typeof key === 'string' && patientKeyPattern.test(key)
}

export function selectedPatient(repository: GitHubRepository, patients: Patient[]) {
  const { selection } = getGitHubSettings()
  if (selection?.bindingId !== repository.id) return null
  return patients.find(patient => patient.key === selection.key) ?? null
}

export function patientResult(repository: GitHubRepository, patients: Patient[]): PatientResult {
  return { ok: true, bindingId: repository.id, patients, current: selectedPatient(repository, patients) }
}
