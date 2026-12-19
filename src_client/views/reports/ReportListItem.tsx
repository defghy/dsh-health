import React from 'react'
import { useApp } from '@client/global'
import { useModal } from '@client/hooks/useModal'
import { ReportType, type HealthReport } from '@host/types'
import { ReportDetail } from './ReportDetail'
import { ReportTag } from './ReportTag'

type Props = {
  report: HealthReport
  time?: string
}

const titleGetters = {
  [ReportType.lab]: (report) => report.name,
  [ReportType.exam]: (report) => report.name,
  [ReportType.record]: (report) => report.diagnoses?.join('、') || report.name,
  [ReportType.prescription]: (report) => report.items.map(item => item.name).join('、') || report.name,
} satisfies { [T in ReportType]: (report: Extract<HealthReport, { type: T }>) => string }

export function ReportListItem({ report, time }: Props) {
  const { t } = useApp()
  const { popup } = useModal()
  const title = titleGetters[report.type](report as any)
  const dept = report.dept?.trim() || report.orderDept?.trim()
  const hospital = report.hospital?.trim()

  function showDetail(trigger: HTMLButtonElement) {
    popup({
      mask: false,
      props: { report },
      content: ReportDetail,
      afterClose: () => trigger.focus({ preventScroll: true }),
    })
  }

  return <AntCard className="health-card report-item">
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
    .health-card.report-item {
      background-color: var(--health-report-card-bg);
      --adm-card-padding-inline: 8px;

      .adm-card-body { padding-block: 8px; }
      h2 { white-space: nowrap; overflow: hidden; }
      .health-actions { flex-wrap: nowrap; margin-top: 8px; }
      .health-muted { margin-right: auto; }
      .adm-button { flex: none; }
    }
  }
`
