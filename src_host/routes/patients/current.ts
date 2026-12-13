import type { PatientState } from './state'
import { patientResult } from './utils'

export function currentPatient({ repository, patients }: PatientState) {
  return patientResult(repository, patients)
}
