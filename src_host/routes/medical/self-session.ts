import { getBinding } from '@host/binding'
import { getCtx } from '@host/global'
import { selfSessionKit } from '@host/logic/dsh-session'
import { parsePatients, readPatientFile } from '@host/routes/patients/state'
import { selectedPatient } from '@host/routes/patients/utils'
import { parseActionRequest } from '@host/routes/utils'
import type { SelfSessionResult } from '@host/types'
import { hostFailure } from '@host/utils/failure'

// 按点击时的患者启动独立会话，不进入报告解析队列。
export async function startSelfSession(request: Request): Promise<SelfSessionResult> {
  try {
    const input = await parseActionRequest<{ patientKey: string }>(request)
    const repository = await getBinding()
    if (!repository) return { ok: false, error: 'bindingChanged' }
    const patient = selectedPatient(repository, parsePatients(await readPatientFile(repository)))
    if (!patient || patient.key !== input?.patientKey) return { ok: false, error: 'patientChanged' }

    const session = await selfSessionKit.start(getCtx(), repository.localProjectPath, patient, request.signal)
    return { ok: true, ...session }
  } catch (error) {
    return hostFailure('selfSessionFailed', error)
  }
}
