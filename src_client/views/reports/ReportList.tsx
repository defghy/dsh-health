import React, { useMemo, useState } from 'react'
import enUS from 'antd-mobile/es/locales/en-US'
import zhCN from 'antd-mobile/es/locales/zh-CN'
import { appEl, useApp } from '@client/global'
import type { HealthReport } from '@host/types'
import { prepareReports, recentRange, reportMeta, reportTypes, shortDate } from './reportModel'
import { ReportListItem } from './ReportListItem'

/** 已归档的报告仅在本地排序、筛选和查看。 */
export function ReportList({ reports }: { reports: HealthReport[] }) {
  const { t } = useApp()
  const rows = useMemo(() => prepareReports(reports), [reports])
  const [range, setRange] = useState(() => recentRange(3))
  const [types, setTypes] = useState(reportTypes)
  const [calendar, setCalendar] = useState(false)
  const earliest = rows.findLast(row => row.time)?.time.day
  const latest = rows[0].time?.day
  const [start, today] = recentRange(12)
  const visible = rows.filter(({ report, time }) => types.includes(report.type)
    && time && time.day >= range[0] && time.day <= range[1])

  return <>
    <div className="health-actions report-dates">
      <AntButton size="small" onClick={() => setCalendar(true)}>
        {range.map(shortDate).join(' ' + t(`至`) + ' ')} ▾
      </AntButton>
      <AntButton size="small" onClick={() => setRange(recentRange(12))}>{t(`近1年`)}</AntButton>
      <AntButton size="small" onClick={() => setRange(recentRange(36))}>{t(`近3年`)}</AntButton>
    </div>
    {calendar && <AntConfigProvider locale={t('reportLocale') === 'en' ? enUS : zhCN}>
      <AntCalendarPicker visible selectionMode="range" defaultValue={range}
        min={earliest < start ? earliest : start} max={latest > today ? latest : today}
        getContainer={() => appEl} popupClassName="report-calendar" title={t(`选择日期范围`)}
        popupBodyStyle={{ minHeight: 0, maxHeight: '100%' }}
        onConfirm={value => value && setRange(value)} onClose={() => setCalendar(false)} closeOnMaskClick />
    </AntConfigProvider>}
    <AntSelector className="report-types" multiple columns={4} value={types} onChange={setTypes}
      options={reportTypes.map(value => ({ value, label: t(reportMeta[value].label) }))} />
    {!visible.length && <AntErrorBlock status="empty" title={t(`数据为空`)} description={null} />}
    {visible.map(({ id, report, time }) => (
      <ReportListItem key={id} report={report} time={time?.text} />
    ))}
  </>
}
