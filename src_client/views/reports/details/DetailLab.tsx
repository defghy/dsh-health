import React from 'react'
import { useApp } from '@client/global'
import type { LabReport } from '@host/types'
import { isAbnormalFlag } from '@client/views/reports/reportModel'
import { fieldLabels } from '@client/views/reports/const'
import { type Props, hasText } from './shared'

const columns = ['name', 'abbr', 'result', 'unit', 'flag', 'refRange'] as const

export function DetailLab({ report }: Props<LabReport>) {
  const { t } = useApp()
  if (!report.items?.length) return null
  return <div className="report-table">
    <table>
      <thead><tr>{columns.map(key => <th key={key}>{t(fieldLabels[key])}</th>)}</tr></thead>
      <tbody>{report.items.map((item, index) =>
        <tr key={index} className={isAbnormalFlag(item.flag) ? 'report-abnormal' : undefined}>
          {columns.map(key => <td key={key}>{hasText(item[key]) ? item[key] : '—'}</td>)}
        </tr>)}</tbody>
    </table>
  </div>
}
