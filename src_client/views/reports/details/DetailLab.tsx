import React from 'react'
import { DetailLayout } from './DetailLayout'
import { useApp } from '@client/global'
import type { LabReport } from '@host/types'
import { isAbnormalFlag } from '@client/views/reports/reportModel'
import { fieldLabels } from '@client/views/reports/const'
import { type Props, hasText } from './shared'

const columns = [
  { key: 'name', width: undefined },
  { key: 'abbr', width: 40 },
  { key: 'result', width: 48 },
  { key: 'unit', width: 48 },
  { key: 'flag', width: 32 },
  { key: 'refRange', width: 90 },
] as const

export function DetailLab({ report, close }: Props<LabReport>) {
  const { t } = useApp()
  const content = !!report.items?.length && <>
    <style href="dsh-health-detail-lab" precedence="default">{css}</style>
    <div className="report-table">
      <table>
        <colgroup>{columns.map(({ key, width }) =>
          <col key={key} style={width ? { width } : undefined} />
        )}</colgroup>
        <thead><tr>{columns.map(({ key }) => <th key={key}>{t(fieldLabels[key])}</th>)}</tr></thead>
        <tbody>{report.items.map((item, index) =>
          <tr key={index} className={isAbnormalFlag(item.flag) ? 'report-abnormal' : undefined}>
            {columns.map(({ key }) => <td key={key}>{hasText(item[key]) ? item[key] : '—'}</td>)}
          </tr>)}</tbody>
      </table>
    </div>
  </>
  return <DetailLayout report={report} title={report.name} content={content} onBack={close} />
}

const css = `
  .health-wrap > .health-panel .report-table {
    overflow-x: auto;
    margin-bottom: 16px;
    font-size: var(--adm-font-size-5);

    table { border-collapse: collapse; table-layout: fixed; width: 100%; min-width: 354px; }
    th, td { padding: 4px 2px; text-align: start; white-space: normal; overflow-wrap: anywhere; border-bottom: 1px solid var(--adm-color-border); }
    th { background: var(--adm-color-fill-content); }
    .report-abnormal { background: rgba(255, 49, 65, .12); }
  }
`
