import React, { useMemo, useRef, useState } from 'react'
import enUS from 'antd-mobile/es/locales/en-US'
import zhCN from 'antd-mobile/es/locales/zh-CN'
import { appEl, useApp } from '@client/global'
import { ReportType, type HealthReport } from '@host/types'
import { ReportDetail } from './ReportDetail'
import { prepareReports, recentRange, reportMeta, reportTypes, shortDate } from './reportModel'
import { ReportTags } from './ReportTag'

/** 已归档的报告仅在本地排序、筛选和查看。 */
export function ReportList({ reports }: { reports: HealthReport[] }) {
  const { t } = useApp()
  const rows = useMemo(() => prepareReports(reports), [reports])
  const [range, setRange] = useState(() => recentRange(3))
  const [types, setTypes] = useState(reportTypes)
  const [calendar, setCalendar] = useState(false)
  const [selected, setSelected] = useState<HealthReport>()
  const trigger = useRef<HTMLButtonElement>(null)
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
    {visible.map(({ id, report, time }) => {
      const title = report.type === ReportType.record
        ? report.diagnoses?.join('、') || report.name
        : report.name
      return <AntCard key={id} className="health-card report-card">
        <div className="report-title">
          <ReportTags report={report} />
          <h2>{title}</h2>
        </div>
        <div className="health-actions">
          <span className="health-muted">{time?.text ?? t(`时间未知`)}</span>
          <AntButton size="mini" disabled>{t(`查看原件`)}</AntButton>
          <AntButton size="mini" color="primary" onClick={event => {
            trigger.current = event.currentTarget
            setSelected(report)
          }}>{t(`查看详情`)}</AntButton>
        </div>
      </AntCard>
    })}
    {selected && <ReportDetail report={selected} onClose={() => {
      setSelected(undefined)
      trigger.current?.focus({ preventScroll: true })
    }} />}
  </>
}
