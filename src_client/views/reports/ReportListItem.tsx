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

  return <AntCard className="health-card" style={{ backgroundColor: '#fffdf2' }} bodyStyle={{ paddingBlock: 8 }}>
    <div className="report-title">
      <ReportTags report={report} />
      <h2 style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{title}</h2>
    </div>
    <div className="health-actions" style={{ flexWrap: 'nowrap', marginTop: 8 }}>
      <span className="health-muted" style={{ marginRight: 'auto' }}>{time ?? t(`时间未知`)}</span>
      <AntButton size="mini" style={{ flex: 'none' }} disabled>{t(`查看原件`)}</AntButton>
      <AntButton size="mini" style={{ flex: 'none' }} color="primary"
        onClick={event => setDetailTrigger(event.currentTarget)}>{t(`查看详情`)}</AntButton>
    </div>
    {detailTrigger && <ReportDetail report={report} onClose={() => {
      setDetailTrigger(undefined)
      detailTrigger.focus({ preventScroll: true })
    }} />}
  </AntCard>
}
