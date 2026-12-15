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
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const start = new Date(end)
  start.setDate(start.getDate() - 89)
  return [start, end]
}

const pad = (value: number) => String(value).padStart(2, '0')

export function shortDate(day: Date) {
  return [day.getFullYear() % 100, day.getMonth() + 1, day.getDate()].map(pad).join('-')
}

// 按原件上的本地日期取值，日期和时分分开比较，区分零点和缺少时间。
function reportTime(report: HealthReport) {
  for (const key of reportMeta[report.type].times) {
    const raw = report[key]
    if (typeof raw !== 'string') continue
    const match = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T]([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?)?$/.exec(raw.trim())
    if (!match) continue
    const [, year, month, date, hour, minute] = match
    const day = new Date(+year, +month - 1, +date)
    if (day.getFullYear() !== +year || day.getMonth() !== +month - 1 || day.getDate() !== +date) continue
    const time = hour ? ' ' + pad(+hour) + ':' + minute : ''
    return { day, minutes: hour ? +hour * 60 + +minute : -1, text: shortDate(day) + time }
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
