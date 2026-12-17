import React from 'react'
import { useApp } from '@client/global'
import type { HealthReport, ReportType } from '@host/types'
import { shortDepartment } from './const'
import { reportMeta } from './reportModel'

type Props = { type: ReportType } | { type: 'dept'; name: string }

export function ReportTag(props: Props) {
  const { t } = useApp()
  if (props.type === 'dept') {
    const label = shortDepartment(props.name)
    return label ? <AntTag color="#14532D">{label}</AntTag> : null
  }
  const { color, label } = reportMeta[props.type]
  return <AntTag color={color}>{t(label)}</AntTag>
}

export function ReportTags({ report }: { report: HealthReport }) {
  const dept = report.dept?.trim() || report.orderDept?.trim()
  return <span className="report-tags">
    <ReportTag type={report.type} />
    {dept && <ReportTag type="dept" name={dept} />}
  </span>
}
