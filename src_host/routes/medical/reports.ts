import { hostFailure } from '@host/utils/failure'
import { lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getBinding } from '@host/binding'
import { parsePatients, readPatientFile } from '@host/routes/patients/state'
import { selectedPatient } from '@host/routes/patients/utils'
import { ReportType, type HealthReport, type ReportsResult } from '@host/types'
import { isMissing } from '@host/utils/paths'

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
