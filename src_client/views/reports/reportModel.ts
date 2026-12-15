import { isValid, lightFormat, parseISO, startOfDay, subDays } from 'date-fns'
import { ReportType, type HealthReport } from '@host/types'

type ReportMeta = {
  [T in ReportType]: {
    label: string
    color: string
    times: (keyof Extract<HealthReport, { type: T }>)[]
  }
}

export const reportMeta: ReportMeta = {
  [ReportType.lab]: { label: 'reportLab', color: '#1664C0', times: ['reportedAt', 'testedAt', 'date'] },
  [ReportType.exam]: { label: 'reportExam', color: '#08786B', times: ['reportedAt', 'examAt', 'date'] },
  [ReportType.record]: { label: 'reportRecord', color: '#7546B8', times: ['visitedAt', 'date'] },
  [ReportType.prescription]: { label: 'reportPrescription', color: '#A45109', times: ['orderedAt', 'date'] },
}

export const reportTypes = Object.values(ReportType)
export type DateRange = [Date, Date]

export function recentRange(today = new Date()): DateRange {
  const end = startOfDay(today)
  return [subDays(end, 89), end]
}

export function shortDate(day: Date) {
  return lightFormat(day, 'yy-MM-dd')
}

// 区分只有日期的报告和明确记录了零点的报告。
function reportTime(report: HealthReport) {
  for (const key of reportMeta[report.type].times) {
    const raw = report[key]
    if (typeof raw !== 'string') continue
    const value = raw.trim()
    const date = parseISO(value)
    if (!isValid(date)) continue
    const hasTime = value.includes(' ')
    return {
      day: startOfDay(date),
      minutes: hasTime ? date.getHours() * 60 + date.getMinutes() : -1,
      text: hasTime ? lightFormat(date, 'yy-MM-dd HH:mm') : shortDate(date),
    }
  }
}

export function prepareReports(reports: HealthReport[]) {
  return reports.map((report, id) => ({ report, id, time: reportTime(report) }))
    .sort((a, b) => (b.time?.day.getTime() ?? -Infinity) - (a.time?.day.getTime() ?? -Infinity)
      || (b.time?.minutes ?? -1) - (a.time?.minutes ?? -1))
}

const abnormalFlags = new Set(['H', 'HH', 'L', 'LL', '↑', '↓', '高', '低', '偏高', '偏低', '异常'])

export function isAbnormalFlag(flag?: string) {
  return abnormalFlags.has(flag?.trim().toUpperCase())
}
