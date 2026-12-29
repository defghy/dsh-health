import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { formatDateTime, validTime } from '../../../../scripts/tools.mts'
import { ReportType, type SelfReport, type DietReport } from '../../../../types/health.ts'
import { ensurePatientDirectory, readJsonL, resolvePatient, writeJsonL } from '../../common/scripts/files.mts'

type Input = Omit<SelfReport, 'id' | 'createdAt'> | Omit<DietReport, 'id'>

// 校验录入内容并补齐由脚本生成的字段。
function createReport(input: Input): SelfReport | DietReport {
  const { type } = input
  const content = input.content?.trim()
  if (!content) throw new Error('记录内容不能为空')
  const id = randomUUID()
  if (type === ReportType.self) {
    const { startTime, endTime } = input
    if (!validTime(startTime) || (endTime !== undefined && (!validTime(endTime) || startTime > endTime))) {
      throw new Error('自述时间无效')
    }
    return { type, id, createdAt: formatDateTime(new Date()), startTime, endTime, content }
  }
  if (type === ReportType.diet) {
    if (!validTime(input.time)) throw new Error('饮食时间无效')
    return { type, id, time: input.time, content, site: input.site }
  }
  throw new Error('仅支持自述和饮食记录')
}

// 同一患者的一批记录按类型追加，写入前先检查所有目标文件。
async function updateSelf() {
  const { values } = parseArgs({
    options: { 'patient-key': { type: 'string' }, reports: { type: 'string' } },
  })
  const patientKey = values['patient-key']
  if (!patientKey || !values.reports) throw new Error('用法：node update_self.ts --patient-key <key> --reports <JSON>')
  if (!await resolvePatient({ patientKey })) throw new Error('患者不匹配')
  const inputs: Input[] = JSON.parse(values.reports)
  if (!Array.isArray(inputs) || !inputs.length) throw new Error('--reports 必须是非空数组')
  const groups = Map.groupBy(inputs.map(createReport), report => report.type)
  const directory = await ensurePatientDirectory(patientKey)
  const updates = []
  for (const [type, incoming] of groups) {
    const path = join(directory, `${type}.json`)
    const reports = await readJsonL<SelfReport | DietReport>(path)
    updates.push({ path, reports: reports.concat(incoming) })
  }
  for (const { path, reports } of updates) await writeJsonL(path, reports)
}

updateSelf().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
