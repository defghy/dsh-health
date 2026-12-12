import React, { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { Progress, RequestError } from '@client/components/Controls'
import type { Translate } from '@client/components/Controls'
import { loadPatients, usePatients } from '@client/store/patients'
import menuCss from './TabMe.css?inline'

/** 「我的」页，显示当前患者，并提供患者管理和 GitHub 绑定入口。 */
export function TabMe({ t }: { t: Translate }) {
  const navigate = useNavigate()
  const { data, failure } = usePatients()
  useEffect(() => { void loadPatients() }, [])
  return (
    <div className="health-stack">
      <AntCard className="health-card" bodyClassName="health-stack">
        <p className="health-muted">{t('currentPatient')}</p>
        {data ? <h2>{data.current?.name ?? t('unboundPatient')}</h2> : !failure && <Progress label={t('patientsLoading')} />}
        {failure && <RequestError message={failure.message} retry={failure.retry} t={t} />}
      </AntCard>
      <AntCard className="health-card health-menu">
        <AntList>
          <AntList.Item arrow>
            <AntButton className="health-action-overlay health-menu-action" fill="none" onClick={() => navigate('/me/patients')}>
              {t('patients')}
            </AntButton>
          </AntList.Item>
          <AntList.Item arrow>
            <AntButton className="health-action-overlay health-menu-action" fill="none"
              onClick={() => navigate('/github-binding', { state: { fromMe: true, step: 1 } })}>
              {t('githubBinding')}
            </AntButton>
          </AntList.Item>
        </AntList>
      </AntCard>
      <style>{menuCss}</style>
    </div>
  )
}
