import type { DateRange } from '@client/components/DateRangePicker'
import { isSameDay, isValid, lightFormat, parseISO, startOfDay, subMonths } from 'date-fns'
import { ReportType, type FileReport, type HealthReport, type SelfReport } from '@host/types'
import type { fieldLabels } from './const'

export type ReportGetters<R extends FileReport = FileReport> = {
  getTitle?(report: R): string | undefined
  getDoctor?(report: R): string | undefined
}

type FileMeta<R extends FileReport> = ReportGetters<R> & {
  extraFields: (keyof R & keyof typeof fieldLabels)[]
}

type ReportMeta = {
  [T in HealthReport['type']]: {
    label: string
    color: string
    times: (keyof Extract<HealthReport, { type: T }>)[]
  } & (T extends FileReport['type'] ? FileMeta<Extract<FileReport, { type: T }>> : {})
}

export const reportMeta: ReportMeta = {
  [ReportType.self]: { label: '自述', color: '#B03265', times: [] },
  [ReportType.diet]: { label: '饮食', color: '#507925', times: ['time'] },
  [ReportType.lab]: {
    label: '检验', color: '#1664C0', times: ['reportedAt', 'testedAt', 'date'],
    extraFields: ['sample', 'sampleNo', 'sampleState', 'collectedAt', 'receivedAt', 'testedAt', 'tester'],
  },
  [ReportType.exam]: {
    label: '检查', color: '#08786B', times: ['reportedAt', 'examAt', 'date'],
    extraFields: ['examAt', 'examiner'],
    getDoctor: report => report.examiner,
  },
  [ReportType.record]: {
    label: '病历', color: '#7546B8', times: ['visitedAt', 'date'],
    extraFields: ['visitedAt', 'signDr'],
    getTitle: report => report.diags?.join('、'),
    getDoctor: report => report.signDr,
  },
  [ReportType.prescription]: {
    label: '处方', color: '#A45109', times: ['orderedAt', 'date'],
    extraFields: ['category', 'copyType', 'orgCode', 'pickupCode', 'payType', 'allergyTest',
      'pharmacy', 'dispenser', 'refAmount'],
    getTitle: report => report.items.map(item => item.name).join('、'),
  },
}

export function getReportDept(report: Pick<FileReport, 'dept' | 'orderDept'>) {
  return report.dept?.trim() || report.orderDept?.trim()
}

export const reportTypes = Object.values(ReportType)
export const defaultReportTypes: ReportType[] = reportTypes.filter(type => type !== ReportType.diet)

export function isFileReport(report: HealthReport): report is FileReport {
  return report.type !== ReportType.self && report.type !== ReportType.diet
}

export function recentRange(months: number, today = new Date()): DateRange {
  const end = startOfDay(today)
  return [subMonths(end, months), end]
}

export function shortDate(day: Date) {
  return lightFormat(day, 'yy-MM-dd')
}

function selfReportTime({ startTime, endTime }: SelfReport) {
  const date = parseISO(startTime)
  let text = lightFormat(date, 'yy-MM-dd HH:mm')
  if (endTime != null) {
    const end = parseISO(endTime)
    text += ' ~ ' + lightFormat(end, isSameDay(date, end) ? 'HH:mm' : 'yy-MM-dd HH:mm')
  }
  return { day: startOfDay(date), minutes: date.getHours() * 60 + date.getMinutes(), text }
}

// 区分只有日期的报告和明确记录了零点的报告。
function reportTime(report: HealthReport) {
  if (report.type === ReportType.self) return selfReportTime(report)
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

export function matchesRange(time: ReturnType<typeof reportTime>, range: DateRange | null) {
  return !range || (!!time && time.day >= range[0] && time.day <= range[1])
}

const abnormalFlags = new Set(['H', 'HH', 'L', 'LL', '↑', '↓', '高', '低', '偏高', '偏低', '异常'])

export function isAbnormalFlag(flag?: string) {
  return abnormalFlags.has(flag?.trim().toUpperCase())
}
