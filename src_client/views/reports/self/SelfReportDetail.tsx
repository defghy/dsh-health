import React, { useState } from 'react'
import { LeftOutline } from 'antd-mobile-icons'
import { lightFormat } from 'date-fns'
import { reqSelfReport } from '@client/api'
import { RequestError } from '@client/components/Controls'
import { SelfReportForm } from '@client/components/modal/SelfReportForm'
import { SelfReportPanel } from './SelfReportPanel'
import { useApp } from '@client/global'
import type { useModal } from '@client/hooks/useModal'
import { getCurrentPatientKey } from '@client/store/patients'
import type { SelfReport } from '@host/types'

type Props = {
  report: SelfReport
  modal: ReturnType<typeof useModal>
  refreshReports: () => void
  close: () => void
}

// 编辑后先更新详情，退出时再刷新列表，避免日期筛选提前卸载弹窗。
export function SelfReportDetail({ report: initial, modal, refreshReports, close }: Props) {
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

  return <SelfReportPanel>
    <style href="dsh-health-self-report-detail" precedence="default">{css}</style>
    <div className="health-actions">
      <AntButton fill="none" size="small" aria-label={t('返回')} disabled={deleting} onClick={back}>
        <LeftOutline aria-hidden="true" />
      </AntButton>
      <h2>{t('患者自述')}</h2>
      <AntButton size="small" color="primary" disabled={deleting} onClick={edit}>{t('编辑')}</AntButton>
      <AntButton size="small" color="danger" fill="none" loading={deleting} onClick={remove}>{t('删除')}</AntButton>
    </div>
    {error && <RequestError message={error} />}
    {report.startTime !== undefined && <div>{t('开始')}　{lightFormat(report.startTime, 'yyyy-MM-dd HH:mm')}</div>}
    {report.endTime !== undefined && <div>{t('结束')}　{lightFormat(report.endTime, 'yyyy-MM-dd HH:mm')}</div>}
    <div className="health-muted">{t('创建时间')}　{lightFormat(report.createdAt, 'yyyy-MM-dd HH:mm')}</div>
    <strong>{t('症状')}</strong>
    <p className="self-report-content">{report.content}</p>
  </SelfReportPanel>
}

const css = `
  .health-wrap > .health-panel .self-report-content {
    white-space: pre-wrap;
    line-height: 1.6;
    margin: 0;
  }
`
