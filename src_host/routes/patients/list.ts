import type { PatientState } from './state'
import { patientResult } from './utils'

export function listPatients({ repository, patients }: PatientState) {
  return patientResult(repository, patients)
}
