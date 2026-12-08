import type { PatientRequest } from '../../types'
import { writePatients } from './journal'
import { PatientFailure } from './state'
import type { PatientState } from './state'
import { patientResult } from './utils'

export async function renamePatient(state: PatientState, payload: Extract<PatientRequest, { action: 'rename' }>) {
  const patients = await writePatients(state, payload, (patients, key, name) => {
    if (!patients.some(patient => patient.key === key)) throw new PatientFailure('patientMissing')
    return patients.map(patient => patient.key === key ? { ...patient, name } : patient)
  })
  return patientResult(state.repository, patients)
}
