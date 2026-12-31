import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getBinding } from '@host/binding'
import { formatDateTime } from '@host/common'
import { repoQueue } from '@host/global'
import { inspectPatientDirectory } from '@host/routes/patients/journal'
import { parsePatients, readPatientFile } from '@host/routes/patients/state'
import { selectedPatient } from '@host/routes/patients/utils'
import { parseActionRequest } from '@host/routes/utils'
import { readLocalState, writeAtomic } from '@host/store/repository'
import { JSONL } from '@host/templates/repo/scripts/tools.mts'
import {
  ReportType, type DietReport, type HealthReport, type ReportRequest, type ReportResult, type ReportsResult, type SelfReport,
} from '@host/types'
import { hostFailure } from '@host/utils/failure'
import { isMissing } from '@host/utils/paths'
import { sync } from '@host/utils/repository-sync'

// 逐级检查目录和文件，拒绝通过符号链接读取其他患者的归档。
async function readReports(root: string, patientKey: string) {
  const users = join(root, 'users')
  const directory = join(users, patientKey)
  for (const path of [users, directory]) {
    const stat = await lstat(path).catch(error => {
      if (!isMissing(error)) throw error
    })
    if (!stat) return []
    if (!stat.isDirectory()) throw new Error('Invalid report directory')
  }

  const reports: HealthReport[] = []
  for (const type of Object.values(ReportType)) {
    const path = join(directory, type + '.json')
    try {
      if (!(await lstat(path)).isFile()) throw new Error('Invalid report file')
      const entries = JSON.parse(await readFile(path, 'utf8'))
      if (!Array.isArray(entries)) throw new Error('Invalid report archive')
      for (const entry of entries) {
        if (entry?.type !== type || (entry.patientKey !== undefined && entry.patientKey !== patientKey)) {
          throw new Error('Unexpected report type or patient')
        }
        reports.push(entry)
      }
    } catch (error) {
      if (!isMissing(error)) throw error
    }
  }
  return reports
}

/** 仅使用当前绑定和已校验的患者档案确定读取范围。 */
export async function getReports(): Promise<ReportsResult> {
  try {
    const repository = await getBinding()
    if (!repository) return { ok: false, error: 'bindingChanged' }
    const current = selectedPatient(repository, parsePatients(await readPatientFile(repository)))
    if (!current) return { ok: false, error: 'patientMissing' }
    const reports = await readReports(repository.localProjectPath, current.key)
    return { ok: true, bindingId: repository.id, patientKey: current.key, reports }
  } catch (error) {
    return hostFailure('reportsReadFailed', error)
  }
}

const invalid = { ok: false, error: 'reportInvalid' } as const

// 串行修改当前患者的自述和饮食记录，避免同时保存时覆盖其他记录。
export async function changeReport(request: Request): Promise<ReportResult> {
  const input = await parseActionRequest<ReportRequest>(request)
  if (!input || (input.type !== 'self' && input.type !== 'diet')) return invalid
  if (!['add', 'update', 'delete'].includes(input.op)) return invalid
  if (input.op !== 'add' && (typeof input.id !== 'string' || !input.id)) return invalid
  if (input.op !== 'delete') {
    const [time, optional] = input.type === 'self' ? ['startTime', 'endTime'] : ['time', 'site']
    const { data } = input
    if (!data || typeof data !== 'object' || Array.isArray(data)) return invalid
    if (input.op === 'add' && (!('content' in data) || !(time in data))) return invalid
    for (const [key, value] of Object.entries(data)) {
      if (key === optional && value === null) continue
      if (![time, optional, 'content'].includes(key) || typeof value !== 'string') return invalid
    }
    if (typeof data.content === 'string') data.content = data.content.trim()
  }

  try {
    return await repoQueue.add(async (): Promise<ReportResult> => {
      const repository = await getBinding()
      if (!repository) return { ok: false, error: 'bindingChanged' }
      const patient = selectedPatient(repository, parsePatients(await readPatientFile(repository)))
      if (!patient || patient.key !== input.patientKey) return { ok: false, error: 'patientMissing' }

      await inspectPatientDirectory(repository, patient.key)
      const directory = join(repository.localProjectPath, 'users', patient.key)
      const path = join(directory, input.type + '.json')
      const records = await readLocalState<(SelfReport | DietReport)[]>(path)
      const reports = records === undefined ? [] : records
      if (!Array.isArray(reports) || reports.some(item => item?.type !== input.type || !item.id)) {
        throw new Error('Invalid report archive')
      }

      let report: SelfReport | DietReport | null = null
      if (input.op === 'add') {
        const id = randomUUID()
        report = input.type === 'self'
          ? { type: 'self', id, createdAt: formatDateTime(new Date()), ...input.data }
          : { type: 'diet', id, ...input.data }
        reports.push(report)
      } else {
        const index = reports.findIndex(item => item.id === input.id)
        if (index < 0) return { ok: false, error: 'reportMissing' }
        if (input.op === 'delete') reports.splice(index, 1)
        else report = Object.assign(reports[index], input.data)
      }

      await mkdir(directory, { recursive: true })
      await writeAtomic(path, JSONL.stringify(reports) + '\n')
      await sync(repository)
      return { ok: true, report }
    })
  } catch (error) {
    return hostFailure('reportWriteFailed', error)
  }
}
