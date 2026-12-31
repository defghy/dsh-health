import React from 'react'
import { useApp } from '@client/global'
import type { DietReport } from '@host/types'
import { DetailLayout } from './DetailLayout'
import { useDeleteReport, type Props } from './shared'

export function DetailDiet(props: Props<DietReport>) {
  const { t } = useApp()
  const { report, close } = props
  const { deleting, deleteButton, deleteError } = useDeleteReport(props)
  const title = <>
    <h2>{t('饮食记录')}</h2>
    {deleteButton}
  </>
  const content = <>
    {deleteError}
    <div className="report-summary">
      <span>{report.time}</span>
      {report.site?.trim() && <span>{report.site}</span>}
    </div>
    <strong>{t('饮食内容')}</strong>
    <p>{report.content}</p>
  </>
  return <DetailLayout report={report} title={title} content={content} onBack={close} backDisabled={deleting} />
}
