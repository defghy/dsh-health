import { getBinding } from '../../binding'
import { onInitCtx } from '../../global'
import { withRepositoryLock } from '../../utils/repository-lock'
import type { PatientRequest, PatientResult } from '../../types'
import { parseActionRequest } from '../utils'
import { addPatient } from './add'
import { currentPatient } from './current'
import { deletePatient } from './delete'
import { resumePatientWrite } from './journal'
import { listPatients } from './list'
import { renamePatient } from './rename'
import { selectPatient } from './select'
import { parsePatients, PatientFailure, readPatientFile } from './state'

async function handlePatients(request: Request) {
  const payload = await parseActionRequest<PatientRequest & { bindingId?: string }>(request)
  const result = await withRepositoryLock(async (): Promise<PatientResult> => {
    try {
      const repository = await getBinding()
      if (!repository || !payload || (payload.bindingId !== undefined && payload.bindingId !== repository.id)) {
        return { ok: false, error: 'bindingChanged' }
      }
      const journal = await resumePatientWrite(repository)
      const raw = await readPatientFile(repository)
      const patients = parsePatients(raw)
      const state = { repository, journal, raw, patients }

      switch (payload.action) {
        case 'list':
          return listPatients(state)
        case 'current':
          return currentPatient(state)
        case 'select':
          return await selectPatient(state, payload.key)
        case 'add':
          return await addPatient(state, payload)
        case 'rename':
          return await renamePatient(state, payload)
        case 'delete':
          return await deletePatient(state, payload)
        default:
          return { ok: false, error: 'operationInvalid' }
      }
    } catch (error) {
      return { ok: false, error: error instanceof PatientFailure ? error.code : 'patientWriteFailed' }
    }
  })
  return Response.json(result)
}

onInitCtx(ctx => {
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/dsh-health/patients',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: handlePatients,
  }), 'health: patient route')
})
