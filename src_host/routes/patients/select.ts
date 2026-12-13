import { wakeMedicalQueue } from '@host/medical/worker'
import { saveGitHubSettings } from '@host/store/github'
import { PatientFailure } from './state'
import type { PatientState } from './state'
import { patientResult, validKey } from './utils'

export async function selectPatient({ repository, patients }: PatientState, key: string) {
  if (!validKey(key)) throw new PatientFailure('patientKeyInvalid')
  if (!patients.some(patient => patient.key === key)) throw new PatientFailure('patientMissing')
  await saveGitHubSettings({ selection: { bindingId: repository.id, key } })
  wakeMedicalQueue(repository)
  return patientResult(repository, patients)
}
