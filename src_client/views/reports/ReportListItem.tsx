import React from 'react'
import { useApp } from '@client/global'
import { useModal } from '@client/hooks/useModal'
import { ReportType, type HealthReport } from '@host/types'
import { getReportDept, isFileReport, reportMeta, type ReportGetters } from './reportModel'
import { DetailLab } from '@client/views/reports/details/DetailLab'
import { DetailExam } from '@client/views/reports/details/DetailExam'
import { DetailRecord } from '@client/views/reports/details/DetailRecord'
import { DetailPrescription } from '@client/views/reports/details/DetailPrescription'
import { DetailDiet } from '@client/views/reports/details/DetailDiet'
import { DetailSelf } from '@client/views/reports/details/DetailSelf'
import type { Props as DetailProps } from '@client/views/reports/details/shared'
import { ReportTag } from './ReportTag'

type Props = {
  report: HealthReport
  refreshReports: () => void
  time?: string
}

const detailComponents = {
  [ReportType.lab]: DetailLab,
  [ReportType.exam]: DetailExam,
  [ReportType.record]: DetailRecord,
  [ReportType.prescription]: DetailPrescription,
  [ReportType.self]: DetailSelf,
  [ReportType.diet]: DetailDiet,
} satisfies { [T in HealthReport['type']]: React.FC<DetailProps<Extract<HealthReport, { type: T }>>> }

// 按报告类型打开对应详情，关闭后恢复按钮焦点。
export function ReportListItem({ report, time, refreshReports }: Props) {
  const { t } = useApp()
  const { popup } = useModal()
  const file = isFileReport(report)
  const title = !file ? report.content : (reportMeta[report.type] as ReportGetters).getTitle?.(report) || report.name
  const dept = file && getReportDept(report)
  const hospital = file && report.hospital?.trim()
  const site = report.type === ReportType.diet && report.site?.trim()

  function showDetail(trigger: HTMLButtonElement) {
    popup({
      mask: false,
      content: detailComponents[report.type] as React.FC<DetailProps<HealthReport>>,
      props: { report, refreshReports },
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
      {site && <AntTag>{site}</AntTag>}
      {dept && <ReportTag type="dept" name={dept} />}
      {hospital && <ReportTag type="hospital" name={hospital} />}
    </div>
    <div className="health-actions">
      <span className="health-muted">{time ?? t(`时间未知`)}</span>
      {file && <AntButton size="mini" disabled>{t(`查看原件`)}</AntButton>}
      <AntButton size="mini" color="primary"
        onClick={event => showDetail(event.currentTarget)}>{t(`查看详情`)}</AntButton>
    </div>
  </AntCard>
}

const css = `
  .health-wrap > .health-panel {
    .report-item {
      h2 { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .health-actions { flex-wrap: nowrap; margin-top: 8px; }
    }
  }
`
