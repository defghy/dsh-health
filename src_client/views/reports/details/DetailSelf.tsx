import React, { useState } from 'react'
import { reqSelfReport } from '@client/api'
import { RequestError } from '@client/components/Controls'
import { SelfReportForm } from '@client/components/modal/SelfReportForm'
import { DetailLayout } from './DetailLayout'
import { useApp } from '@client/global'
import { getCurrentPatientKey } from '@client/store/patients'
import type { SelfReport } from '@host/types'
import type { Props } from './shared'

// 编辑后先更新详情，退出时再刷新列表，避免日期筛选提前卸载弹窗。
export function DetailSelf({ report: initial, modal, refreshReports, close }: Props<SelfReport>) {
  const { t } = useApp()
  const [patientKey] = useState(getCurrentPatientKey)
  const [report, setReport] = useState(initial)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string>()

  function back() {
    close()
    if (report !== initial) refreshReports()
  }

  function edit() {
    modal.popup({
      mask: false, content: SelfReportForm,
      props: { report, onSaved: setReport },
    })
  }

  async function remove() {
    const action = await modal.confirm({
      title: t('删除自述'), content: t('确定删除这条自述吗？'), confirmText: t('删除'), danger: true,
    })
    if (action !== 'confirm') return
    setDeleting(true)
    try {
      const result = await reqSelfReport({ action: 'delete-self', patientKey, id: report.id })
      if (result.ok === false) return setError(result.error)
      close()
      refreshReports()
    } catch {
      setError('connectionError')
    } finally {
      setDeleting(false)
    }
  }

  const title = <>
    <h2>{t('患者自述')}</h2>
    <AntButton size="small" color="primary" disabled={deleting} onClick={edit}>{t('编辑')}</AntButton>
    <AntButton size="small" color="danger" fill="none" loading={deleting} onClick={remove}>{t('删除')}</AntButton>
  </>
  const content = <>
    {error && <RequestError message={error} />}
    <div>{t('开始')}　{report.startTime}</div>
    {report.endTime !== undefined && <div>{t('结束')}　{report.endTime}</div>}
    <div className="health-muted">{t('创建时间')}　{report.createdAt}</div>
    <strong>{t('症状')}</strong>
    <p>{report.content}</p>
  </>
  return <DetailLayout report={report} title={title} content={content} onBack={back} backDisabled={deleting} />
}
