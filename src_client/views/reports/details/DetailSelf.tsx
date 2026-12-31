import React, { useState } from 'react'
import { SelfReportForm } from '@client/components/modal/SelfReportForm'
import { useApp } from '@client/global'
import { useModal } from '@client/hooks/useModal'
import type { SelfReport } from '@host/types'
import { DetailLayout } from './DetailLayout'
import { useDeleteReport, type Props } from './shared'

// 编辑后先更新详情，退出时再刷新列表，避免日期筛选提前卸载弹窗。
export function DetailSelf(props: Props<SelfReport>) {
  const { t } = useApp()
  const { popup } = useModal()
  const [report, setReport] = useState(props.report)
  const { deleting, deleteButton, deleteError } = useDeleteReport(props)

  function back() {
    props.close()
    if (report !== props.report) props.refreshReports()
  }

  function edit() {
    popup({
      mask: false, content: SelfReportForm,
      props: { report, onSaved: setReport },
    })
  }

  const title = <>
    <h2>{t('患者自述')}</h2>
    <AntButton size="small" color="primary" disabled={deleting} onClick={edit}>{t('编辑')}</AntButton>
    {deleteButton}
  </>
  const content = <>
    {deleteError}
    <div>{t('开始')}　{report.startTime}</div>
    {report.endTime != null && <div>{t('结束')}　{report.endTime}</div>}
    <div className="health-muted">{t('创建时间')}　{report.createdAt}</div>
    <strong>{t('症状')}</strong>
    <p>{report.content}</p>
  </>
  return <DetailLayout report={report} title={title} content={content} onBack={back} backDisabled={deleting} />
}
