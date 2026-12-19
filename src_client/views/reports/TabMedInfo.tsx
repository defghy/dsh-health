import React, { useEffect, useState } from 'react'
import { useApp } from '@client/global'
import { Link, useNavigate } from 'react-router'
import { reqReports } from '@client/api'
import { Progress, RequestError } from '@client/components/Controls'
import { loadPatients, usePatients } from '@client/store/patients'
import type { HealthReport } from '@host/types'
import { ReportList } from './ReportList'

export function TabMedInfo() {
  const { t } = useApp()
  const { data, failure, loading } = usePatients()
  if (failure) return <RequestError {...failure} retry={failure.retry ?? loadPatients} />
  if (loading || !data) return <Progress label={t(`正在读取患者档案…`)} />
  if (!data.current) {
    const [before, after] = t(`请先在「{patients}」中选择当前患者。`).split('{patients}')
    return <AntCard className="health-card">{before}<Link to="/me/patients">{t(`患者管理`)}</Link>{after}</AntCard>
  }
  return <PatientReports key={data.bindingId + '/' + data.current.key}
    bindingId={data.bindingId} patientKey={data.current.key} />
}

// 切换患者或离开页面后，丢弃旧请求的结果。
function PatientReports({ bindingId, patientKey }: { bindingId: string; patientKey: string }) {
  const { t } = useApp()
  const navigate = useNavigate()
  const [reports, setReports] = useState<HealthReport[]>()
  const [error, setError] = useState<string>()
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    setError(undefined)
    reqReports().then(result => {
      if (!active) return
      if (result.ok === true ? result.bindingId !== bindingId : result.error === 'bindingChanged') {
        navigate('/', { replace: true, state: { refresh: true } })
      } else if (result.ok === true ? result.patientKey !== patientKey : result.error === 'patientMissing') {
        void loadPatients()
      } else if (result.ok === false) {
        setError(result.error)
      } else {
        setReports(result.reports)
      }
    }).catch(() => {
      if (active) setError('connectionError')
    })
    return () => { active = false }
  }, [bindingId, patientKey, attempt, navigate])

  if (error) return <RequestError message={error} retry={() => setAttempt(attempt + 1)} />
  if (!reports) return <Progress label={t(`正在读取报告…`)} />
  if (!reports.length) {
    return <AntErrorBlock status="empty" title={t(`暂无报告`)} description={null}>
      <AntButton size="small" color="primary" onClick={() => navigate('/upload')}>{t(`去上传资料`)}</AntButton>
    </AntErrorBlock>
  }
  return <>
    <style href="dsh-health-tab-med-info" precedence="default">{css}</style>
    <ReportList reports={reports} />
  </>
}

const css = `
  .health-wrap > .health-panel {
    .report-dates .adm-button { padding-inline: 8px; }
    .report-types { max-width: 258px; --gap: 6px; --padding: 4px 2px; }
    .report-title { display: flex; align-items: center; gap: 8px; }
    .report-title, .report-title h2 { flex: 1; min-width: 0; }
    .report-tags:not(:empty) { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; margin-top: 8px; }

    /* 限制组件库的 fixed 弹层及遮罩在面板内。 */
    .report-calendar {
      position: absolute;
      inset: 0;
      contain: layout;
      touch-action: auto !important;
    }
    &:has(.report-calendar) .health-main { overflow: hidden; }
    .report-calendar .adm-popup-body { display: flex; flex-direction: column; }
    .report-calendar .adm-calendar-picker-view { min-height: 0; display: flex; flex-direction: column; }
    .report-calendar .adm-calendar-picker-footer { flex: none; }
  }
`
