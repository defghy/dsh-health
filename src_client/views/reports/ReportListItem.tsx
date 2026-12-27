import React from 'react'
import { useApp } from '@client/global'
import { useModal } from '@client/hooks/useModal'
import type { FileReport } from '@host/types'
import { getReportDept, reportMeta, type ReportGetters } from './reportModel'
import { ReportDetail } from './ReportDetail'
import { ReportTag } from './ReportTag'

type Props = {
  report: FileReport
  time?: string
}

export function ReportListItem({ report, time }: Props) {
  const { t } = useApp()
  const { popup } = useModal()
  const { getTitle }: ReportGetters = reportMeta[report.type]
  const title = getTitle?.(report) || report.name
  const dept = getReportDept(report)
  const hospital = report.hospital?.trim()

  function showDetail(trigger: HTMLButtonElement) {
    popup({
      mask: false,
      props: { report },
      content: ReportDetail,
      afterClose: () => trigger.focus({ preventScroll: true }),
    })
  }

  return <AntCard className="health-card report-item file-report-item">
    <style href="dsh-health-report-item" precedence="default">{css}</style>
    <div className="report-title">
      <ReportTag type={report.type} />
      <h2>{title}</h2>
    </div>
    <div className="report-tags">
      {dept && <ReportTag type="dept" name={dept} />}
      {hospital && <ReportTag type="hospital" name={hospital} />}
    </div>
    <div className="health-actions">
      <span className="health-muted">{time ?? t(`时间未知`)}</span>
      <AntButton size="mini" disabled>{t(`查看原件`)}</AntButton>
      <AntButton size="mini" color="primary"
        onClick={event => showDetail(event.currentTarget)}>{t(`查看详情`)}</AntButton>
    </div>
  </AntCard>
}

const css = `
  .health-wrap > .health-panel {
    .file-report-item {
      h2 { white-space: nowrap; overflow: hidden; }
      .health-actions { flex-wrap: nowrap; margin-top: 8px; }
    }
  }
`
