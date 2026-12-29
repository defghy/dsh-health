import { randomUUID } from 'node:crypto'
import { mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { getBinding } from '@host/binding'
import { selfSessionKit } from '@host/logic/dsh-session'
import { getCtx, repoQueue } from '@host/global'
import { inspectPatientDirectory } from '@host/routes/patients/journal'
import { parsePatients, readPatientFile } from '@host/routes/patients/state'
import { selectedPatient } from '@host/routes/patients/utils'
import { parseActionRequest } from '@host/routes/utils'
import { readLocalState, writeAtomic } from '@host/store/repository'
import { JSONL } from '@host/templates/repo/scripts/tools.mts'
import { ReportType, type SelfReport, type SelfReportRequest, type SelfReportResult, type SelfSessionResult } from '@host/types'
import { formatDateTime, validTime } from '@host/common'
import { hostFailure } from '@host/utils/failure'
import { sync } from '@host/utils/repository-sync'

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

// 串行修改当前患者的自述，避免同时保存时覆盖其他记录。
export async function changeSelfReport(request: Request): Promise<SelfReportResult> {
  const input = await parseActionRequest<SelfReportRequest>(request)
  if (!input || (input.id !== undefined && typeof input.id !== 'string')) return { ok: false, error: 'selfReportInvalid' }
  try {
    return await repoQueue.add(async (): Promise<SelfReportResult> => {
      const repository = await getBinding()
      if (!repository) return { ok: false, error: 'bindingChanged' }
      const patient = selectedPatient(repository, parsePatients(await readPatientFile(repository)))
      if (!patient || patient.key !== input.patientKey) return { ok: false, error: 'patientMissing' }

      await inspectPatientDirectory(repository, patient.key)
      const directory = join(repository.localProjectPath, 'users', patient.key)
      const path = join(directory, 'self.json')
      const records = await readLocalState<SelfReport[]>(path)
      const reports = records === undefined ? [] : records
      if (!Array.isArray(reports) || reports.some(item => item?.type !== ReportType.self || !item.id)) {
        throw new Error('Invalid self report archive')
      }
      const index = reports.findIndex(item => item.id === input.id)
      if ((input.action === 'delete-self' || input.id !== undefined) && index < 0) {
        return { ok: false, error: 'selfReportMissing' }
      }

      let report: SelfReport | null = null
      if (input.action === 'delete-self') {
        reports.splice(index, 1)
      } else {
        const { startTime, endTime, content } = input
        if (typeof content !== 'string' || !content.trim() || !validTime(startTime)
          || (endTime !== undefined && (!validTime(endTime) || startTime > endTime))) {
          return { ok: false, error: 'selfReportInvalid' }
        }
        report = {
          type: ReportType.self, id: input.id ?? randomUUID(), createdAt: reports[index]?.createdAt ?? formatDateTime(new Date()),
          startTime, endTime, content: content.trim(),
        }
        if (index < 0) reports.push(report)
        else reports[index] = report
      }
      await mkdir(directory, { recursive: true })
      await writeAtomic(path, JSONL.stringify(reports) + '\n')
      await sync(repository)
      return { ok: true, report }
    })
  } catch (error) {
    return hostFailure('selfReportWriteFailed', error)
  }
}
