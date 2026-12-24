import React, { useMemo, useState } from 'react'
import { useApp } from '@client/global'
import { DateRangePicker, type DateRange } from '@client/components/DateRangePicker'
import { ReportType, type HealthReport } from '@host/types'
import { matchesRange, prepareReports, recentRange, reportMeta, reportTypes } from './reportModel'
import { ReportListItem } from './ReportListItem'
import { SelfReportListItem } from '@client/views/reports/self/SelfReportListItem'

type Props = { reports: HealthReport[]; refreshReports: () => void }

// 在当前患者的报告中按类型和日期筛选。
export function ReportList({ reports, refreshReports }: Props) {
  const { t } = useApp()
  const rows = useMemo(() => prepareReports(reports), [reports])
  const [range, setRange] = useState<DateRange | null>(() => recentRange(3))
  const [types, setTypes] = useState(reportTypes)
  const earliest = rows.findLast(row => row.time)?.time.day
  const latest = rows[0]?.time?.day
  const [start, today] = recentRange(36)
  const visible = rows.filter(({ report, time }) => types.includes(report.type)
    && matchesRange(time, range))

  return <>
    <DateRangePicker showFormat="YY-MM-DD" value={range} onChange={setRange}
      bounds={[earliest < start ? earliest : start, latest > today ? latest : today]}
      shortcuts={[
        { title: t('近1年'), range: () => recentRange(12) },
        { title: t('近3年'), range: () => recentRange(36) },
        { title: t('不限'), range: () => null },
      ]} />
    <AntSelector className="report-types" multiple columns={5} value={types} onChange={setTypes}
      options={reportTypes.map(value => ({ value, label: t(reportMeta[value].label) }))} />
    {!visible.length && <AntErrorBlock status="empty" title={t(`数据为空`)} description={null} />}
    {visible.map(({ id, report, time }) => report.type === ReportType.self
      ? <SelfReportListItem key={report.id} report={report} time={time.text}
          refreshReports={refreshReports} />
      : <ReportListItem key={id} report={report} time={time?.text} />)}
  </>
}
