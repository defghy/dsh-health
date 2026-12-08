import type { PatientRequest } from '../../types'
import { writePatients } from './journal'
import { PatientFailure } from './state'
import type { PatientState } from './state'
import { patientResult } from './utils'

export async function deletePatient(state: PatientState, payload: Extract<PatientRequest, { action: 'delete' }>) {
  const patients = await writePatients(state, payload, (patients, key) => {
    if (!patients.some(patient => patient.key === key)) throw new PatientFailure('patientMissing')
    return patients.filter(patient => patient.key !== key)
  })
  return patientResult(state.repository, patients)
}
