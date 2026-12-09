import { getBinding } from '../../binding'
import { withMedicalQueuePaused } from '../../medical/worker'
import { onInitCtx } from '../../global'
import { withRepositoryLock } from '../../utils/repository-lock'
import type { PatientRequest, PatientResult } from '../../types'
import { parseActionRequest } from '../utils'
import { addPatient } from './add'
import { currentPatient } from './current'
import { deletePatient } from './delete'
import { inspectPatientDirectory, patientMutation, resumePatientWrite } from './journal'
import { listPatients } from './list'
import { renamePatient } from './rename'
import { selectPatient } from './select'
import { parsePatients, PatientFailure, readPatientFile } from './state'

async function loadPatientState(bindingId?: string) {
  const repository = await getBinding()
  if (!repository || (bindingId !== undefined && bindingId !== repository.id)) {
    throw new PatientFailure('bindingChanged')
  }
  const journal = await resumePatientWrite(repository)
  const raw = await readPatientFile(repository)
  return { repository, journal, raw, patients: parsePatients(raw) }
}

async function handlePatients(request: Request) {
  const payload = await parseActionRequest<PatientRequest & { bindingId?: string }>(request)
  try {
    if (!payload) throw new PatientFailure('bindingChanged')
    if (payload.action === 'delete') {
      const result = await withMedicalQueuePaused(async () => {
        const state = await loadPatientState(payload.bindingId)
        const { completed } = patientMutation(state.journal, payload)
        if (!completed) {
          if (!state.patients.some(patient => patient.key === payload.key)) throw new PatientFailure('patientMissing')
          await inspectPatientDirectory(state.repository, payload.key)
        }
        return {
          pause: !completed,
          async run() {
            return deletePatient(await loadPatientState(state.repository.id), payload)
          },
        }
      })
      return Response.json(result)
    }

    const result = await withRepositoryLock(async (): Promise<PatientResult> => {
      const state = await loadPatientState(payload.bindingId)
      switch (payload.action) {
        case 'list':
          return listPatients(state)
        case 'current':
          return currentPatient(state)
        case 'select':
          return selectPatient(state, payload.key)
        case 'add':
          return addPatient(state, payload)
        case 'rename':
          return renamePatient(state, payload)
        default:
          return { ok: false, error: 'operationInvalid' }
      }
    })
    return Response.json(result)
  } catch (error) {
    return Response.json({ ok: false, error: error instanceof PatientFailure ? error.code : 'patientWriteFailed' } satisfies PatientResult)
  }
}

onInitCtx(ctx => {
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/dsh-health/patients',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: handlePatients,
  }), 'health: patient route')
})
