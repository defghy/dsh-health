import React, { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { RequestError } from '../components/Controls'
import type { Translate } from '../components/Controls'
import { usePatients } from '../store/patients'

/** 「我的」页，显示当前患者，并提供患者管理和 GitHub 绑定入口。 */
export function TabMe({ t }: { t: Translate }) {
  const navigate = useNavigate()
  const { data, failure, load } = usePatients()
  useEffect(() => { void load() }, [load])
  return (
    <div className="health-stack">
      <section className="health-card health-stack">
        <p className="health-muted">{t('currentPatient')}</p>
        {data ? <h2>{data.current?.name ?? t('unboundPatient')}</h2>
          : !failure && <p role="status">{t('patientsLoading')}</p>}
        {failure && <RequestError message={failure.message} retry={failure.retry} t={t} />}
      </section>
      <section className="health-card health-menu">
        <button type="button" onClick={() => navigate('/me/patients')}>{t('patients')} <span aria-hidden="true">›</span></button>
        <button type="button" onClick={() => navigate('/github-binding', { state: { fromMe: true, step: 1 } })}>
          {t('githubBinding')} <span aria-hidden="true">›</span>
        </button>
      </section>
    </div>
  )
}
