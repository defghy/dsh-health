import React, { useMemo, useRef, useState } from 'react'
import enUS from 'antd-mobile/es/locales/en-US'
import zhCN from 'antd-mobile/es/locales/zh-CN'
import type { Translate } from '@client/components/Controls'
import { appEl } from '@client/global'
import type { HealthReport } from '@host/types'
import { ReportDetail } from './ReportDetail'
import { prepareReports, recentRange, reportMeta, reportTypes, shortDate, type DateRange } from './reportModel'

/** 已归档的报告仅在本地排序、筛选和查看。 */
export function ReportList({ reports, t }: { reports: HealthReport[]; t: Translate }) {
  const rows = useMemo(() => prepareReports(reports), [reports])
  const [range, setRange] = useState<DateRange | null>(recentRange)
  const [types, setTypes] = useState(reportTypes)
  const [calendar, setCalendar] = useState(false)
  const [selected, setSelected] = useState<HealthReport>()
  const trigger = useRef<HTMLButtonElement>(null)
  const earliest = rows.findLast(row => row.time)?.time.day
  const latest = rows[0].time?.day
  const [start, today] = recentRange()
  const visible = rows.filter(({ report, time }) => types.includes(report.type)
    && (!range || (time && time.day >= range[0] && time.day <= range[1])))

  return <>
    <div className="health-actions report-dates">
      <AntButton size="small" onClick={() => setCalendar(true)}>
        {range ? range.map(shortDate).join(' ' + t('reportTo') + ' ') : t('reportRange')} ▾
      </AntButton>
      <AntButton size="small" onClick={() => setRange(recentRange())}>{t('reportRecent')}</AntButton>
      <AntButton size="small" color={!range ? 'primary' : 'default'} onClick={() => setRange(null)}>
        {t('reportAll')}
      </AntButton>
    </div>
    {calendar && <AntConfigProvider locale={t('reportLocale') === 'en' ? enUS : zhCN}>
      <AntCalendarPicker visible selectionMode="range" defaultValue={range}
        min={earliest < start ? earliest : start} max={latest > today ? latest : today}
        getContainer={() => appEl} popupClassName="report-calendar" title={t('reportRange')}
        popupBodyStyle={{ minHeight: 0, maxHeight: '100%' }}
        onConfirm={value => value && setRange(value)} onClose={() => setCalendar(false)} closeOnMaskClick />
    </AntConfigProvider>}
    <div className="report-types">
      {reportTypes.map(type => {
        const { color, label } = reportMeta[type]
        const checked = types.includes(type)
        return <AntButton key={type} size="small" aria-pressed={checked}
          style={{ '--border-color': color, '--background-color': checked ? color : 'transparent',
            '--text-color': checked ? '#fff' : color }}
          onClick={() => setTypes(checked ? types.filter(item => item !== type) : [...types, type])}>
          {checked && '✓ '}{t(label)}
        </AntButton>
      })}
    </div>
    {!visible.length && <div className="health-actions">
      {t('reportNoMatches')}
      <AntButton size="small" onClick={() => { setRange(recentRange()); setTypes(reportTypes) }}>
        {t('reportReset')}
      </AntButton>
    </div>}
    {visible.map(({ id, report, time }) => {
      const { label, color } = reportMeta[report.type]
      return <AntCard key={id} className="health-card report-card">
        <div className="report-heading"><h2>{report.name}</h2><strong style={{ color }}>{t(label)}</strong></div>
        <p className="health-muted">{time?.text ?? t('reportUnknown')}</p>
        <div className="health-actions">
          <AntButton size="small" disabled>{t('reportOriginal')}</AntButton>
          <AntButton size="small" color="primary" onClick={event => {
            trigger.current = event.currentTarget
            setSelected(report)
          }}>{t('reportDetail')}</AntButton>
        </div>
      </AntCard>
    })}
    {selected && <ReportDetail report={selected} t={t} onClose={() => {
      setSelected(undefined)
      trigger.current?.focus({ preventScroll: true })
    }} />}
  </>
}
