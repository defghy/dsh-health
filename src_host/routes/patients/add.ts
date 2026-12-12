import type { PatientRequest } from '@host/types'
import { writePatients } from './journal'
import { PatientFailure } from './state'
import type { PatientState } from './state'
import { patientResult } from './utils'

export async function addPatient(state: PatientState, payload: Extract<PatientRequest, { action: 'add' }>) {
  const patients = await writePatients(state, payload, (patients, key, name) => {
    if (patients.some(patient => patient.key === key)) throw new PatientFailure('patientKeyExists')
    return [...patients, { name, key }]
  })
  return patientResult(state.repository, patients)
}
