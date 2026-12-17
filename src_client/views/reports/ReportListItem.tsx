import React, { useState } from 'react'
import { useApp } from '@client/global'
import { ReportType, type HealthReport } from '@host/types'
import { ReportDetail } from './ReportDetail'
import { ReportTags } from './ReportTag'

type Props = {
  report: HealthReport
  time?: string
}

export function ReportListItem({ report, time }: Props) {
  const { t } = useApp()
  const [detailTrigger, setDetailTrigger] = useState<HTMLButtonElement>()
  const title = report.type === ReportType.record
    ? report.diagnoses?.join('、') || report.name
    : report.name

  return <AntCard className="health-card report-item">
    <style>{css}</style>
    <div className="report-title">
      <ReportTags report={report} />
      <h2>{title}</h2>
    </div>
    <div className="health-actions">
      <span className="health-muted">{time ?? t(`时间未知`)}</span>
      <AntButton size="mini" disabled>{t(`查看原件`)}</AntButton>
      <AntButton size="mini" color="primary"
        onClick={event => setDetailTrigger(event.currentTarget)}>{t(`查看详情`)}</AntButton>
    </div>
    {detailTrigger && <ReportDetail report={report} onClose={() => {
      setDetailTrigger(undefined)
      detailTrigger.focus({ preventScroll: true })
    }} />}
  </AntCard>
}

const css = `
  .report-item {
    background-color: #fffdf2;
  }
  .report-item .adm-card-body { padding-block: 8px; }
  .report-item h2 { white-space: nowrap; overflow: hidden; }
  .report-item .health-actions { flex-wrap: nowrap; margin-top: 8px; }
  .report-item .health-muted { margin-right: auto; }
  .report-item .adm-button { flex: none; }
`
