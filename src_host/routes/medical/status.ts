import { hostFailure } from '@host/utils/failure'
import { getBinding } from '@host/binding'
import { readMedicalSnapshot } from '@host/medical/queue'
import type { MedicalStatusResult } from '@host/types'
import { PatientFailure, parsePatients, readPatientFile } from '@host/routes/patients/state'
import { selectedPatient } from '@host/routes/patients/utils'

/** 汇总当前绑定仓库的原件处理状态。 */
export async function getMedicalStatus(): Promise<MedicalStatusResult> {
  try {
    const repository = await getBinding()
    if (!repository) return { ok: false, error: 'bindingChanged' }
    const current = selectedPatient(repository, parsePatients(await readPatientFile(repository)))
    const { queue, rawFiles } = await readMedicalSnapshot(repository)
    const counts = { queued: 0, parsing: 0, succeeded: 0, failed: 0 }
    for (const file of Object.values(rawFiles)) counts[file.state]++
    return {
      ok: true, bindingId: repository.id, current, counts,
      batches: queue.batches.filter(batch => batch.bindingId === repository.id)
        .map(({ id, sessionId, state, files }) => ({ id, sessionId, state, count: files.length })),
    }
  } catch (error) {
    return hostFailure(error instanceof PatientFailure ? error.code : 'medicalStatusFailed', error)
  }
}
