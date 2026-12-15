import React, { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { reqReports } from '@client/api'
import { Progress, RequestError, type Translate } from '@client/components/Controls'
import { loadPatients, usePatients } from '@client/store/patients'
import type { HealthReport } from '@host/types'
import { ReportList } from './ReportList'
import reportCss from './TabMedInfo.css?inline'

export function TabMedInfo({ t }: { t: Translate }) {
  const { data, failure, loading } = usePatients()
  if (failure) return <RequestError {...failure} retry={failure.retry ?? loadPatients} t={t} />
  if (loading || !data) return <Progress label={t('patientsLoading')} />
  if (!data.current) {
    const [before, after] = t('medicalPatientRequired').split('{patients}')
    return <AntCard className="health-card">{before}<Link to="/me/patients">{t('patients')}</Link>{after}</AntCard>
  }
  return <PatientReports key={data.bindingId + '/' + data.current.key}
    bindingId={data.bindingId} patientKey={data.current.key} t={t} />
}

// 切换患者或离开页面后，丢弃旧请求的结果。
function PatientReports({ bindingId, patientKey, t }: { bindingId: string; patientKey: string; t: Translate }) {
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

  if (error) return <RequestError message={error} retry={() => setAttempt(attempt + 1)} t={t} />
  if (!reports) return <Progress label={t('reportsLoading')} />
  if (!reports.length) return <AntCard className="health-card">{t('reportsEmpty')}</AntCard>
  return <>
    <style>{reportCss}</style>
    <ReportList reports={reports} t={t} />
  </>
}
