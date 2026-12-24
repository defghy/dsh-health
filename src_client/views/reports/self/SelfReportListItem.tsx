import React from 'react'
import { useApp } from '@client/global'
import { useModal } from '@client/hooks/useModal'
import type { SelfReport } from '@host/types'
import { ReportTag } from '@client/views/reports/ReportTag'
import { SelfReportDetail } from './SelfReportDetail'

type Props = {
  report: SelfReport
  time?: string
  refreshReports: () => void
}

export function SelfReportListItem({ report, time, refreshReports }: Props) {
  const { t } = useApp()
  const modal = useModal()

  function showDetail(trigger: HTMLButtonElement) {
    modal.popup({
      mask: false,
      content: SelfReportDetail,
      props: { report, refreshReports, modal },
      afterClose: () => trigger.focus({ preventScroll: true }),
    })
  }

  return <AntCard className="health-card report-item self-report-item">
    <style href="dsh-health-self-report-item" precedence="default">{css}</style>
    <div className="report-title">
      <ReportTag type={report.type} />
      <h2>{report.content}</h2>
    </div>
    <div className="health-actions">
      <span className="health-muted">{time ?? t('时间未知')}</span>
      <AntButton size="mini" color="primary" onClick={event => showDetail(event.currentTarget)}>
        {t('查看详情')}
      </AntButton>
    </div>
  </AntCard>
}

const css = `
  .health-wrap > .health-panel .self-report-item {
    h2 {
      display: -webkit-box;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      overflow: hidden;
      overflow-wrap: anywhere;
    }
    .health-actions { margin-top: 8px; }
  }
`
