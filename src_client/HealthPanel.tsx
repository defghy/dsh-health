import React, { useCallback, useEffect, useState } from 'react'
import { MemoryRouter, Navigate, Outlet, Route, Routes, useLocation, useNavigate, useOutletContext } from 'react-router'
import antdMobileCss from 'antd-mobile/bundle/style.css?inline'
import type { GitHubRepository } from '../src_host/types'
import { BindingRequestError, GithubBinding, readBinding } from './auth/GithubBinding'
import type { BindingState } from './auth/GithubBinding'
import { Progress, RequestError } from './Controls'
import type { Translate } from './Controls'
import { Patients, usePatients } from './Patients'
import type { PatientView } from './Patients'
import { SyncFeedback } from './SyncFeedback'
import css from './HealthPanel.css?inline'

const tabs = [
  { path: '/records', title: 'records' },
  { path: '/upload', title: 'upload' },
  { path: '/me', title: 'me' },
]

export function HealthPanel({ t }: { t: Translate }) {
  return <MemoryRouter><HealthApp t={t} /></MemoryRouter>
}

function HealthApp({ t }: { t: Translate }) {
  const location = useLocation()
  const navigate = useNavigate()
  const [binding, setBinding] = useState<BindingState>()
  const [error, setError] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  const [managementCheck, setManagementCheck] = useState<{ key: string; error?: string }>()
  const path = location.pathname
  const fromMe = !!location.state?.fromMe
  const verifyingManagement = path === '/github-binding' && fromMe
  const repository = binding?.repository
  const onBindingChanged = useCallback(() => {
    setBinding(undefined)
    setError(undefined)
    setAttempt(value => value + 1)
    navigate('/', { replace: true })
  }, [navigate])

  useEffect(() => {
    let active = true
    setError(undefined)
    void readBinding().then(value => {
      if (active) setBinding(value)
    }).catch(failure => {
      if (active) setError(failure instanceof BindingRequestError ? failure.messageKey : 'connectionError')
    })
    return () => { active = false }
  }, [attempt])

  useEffect(() => {
    if (!verifyingManagement) return
    let active = true
    setManagementCheck(undefined)
    void readBinding().then(value => {
      if (!active) return
      setBinding(value)
      setManagementCheck({ key: location.key })
    }).catch(failure => {
      if (!active) return
      setManagementCheck({ key: location.key, error: failure instanceof BindingRequestError ? failure.messageKey : 'connectionError' })
    })
    return () => { active = false }
  }, [verifyingManagement, location.key, attempt])

  const checked = !verifyingManagement || managementCheck?.key === location.key
  const managementError = verifyingManagement && checked ? managementCheck?.error : undefined
  const title = tabs.find(tab => tab.path === path)?.title
    ?? (path === '/me/patients' ? 'patients' : path === '/github-binding' ? 'githubBinding' : 'panel')

  return (
    <section className="health-panel">
      <style>{antdMobileCss}</style>
      <style>{css}</style>
      <header className="health-header">
        <div className="health-width">
          {path === '/me/patients' && (
            <button type="button" aria-label={t('back')} onClick={() => navigate(-1)}><span aria-hidden="true">‹</span></button>
          )}
          <h1>{t(title)}</h1>
        </div>
      </header>
      <Routes>
        <Route path="/" element={
          binding ? <Navigate replace to={repository ? '/records' : '/github-binding'} />
            : <div className="health-main"><div className="health-width">
                {error ? <RequestError message={error} retry={() => setAttempt(value => value + 1)} t={t} />
                  : <Progress label={t('loading')} />}
              </div></div>
        } />
        <Route path="/github-binding" element={
          binding ? <div className="health-main"><div className="health-width">
            {!checked ? <Progress label={t('loading')} />
              : managementError ? <RequestError message={managementError} retry={() => setAttempt(value => value + 1)} t={t} />
                : <GithubBinding t={t} binding={binding} onBinding={setBinding} fromMe={fromMe}
                    onBindingChanged={onBindingChanged}
                    onDone={() => fromMe ? navigate(-1) : navigate('/records', { replace: true })} />}
          </div></div> : <Navigate replace to="/" />
        } />
        <Route element={repository ? <BoundPanel key={repository.id} repository={repository} t={t} onBindingChanged={onBindingChanged} />
          : <Navigate replace to="/" />}>
          <Route path="/records" element={<section className="health-card"><p>{t('recordsEmpty')}</p></section>} />
          <Route path="/upload" element={<Upload t={t} />} />
          <Route path="/me" element={<Me t={t} />} />
          <Route path="/me/patients" element={<PatientPage t={t} />} />
        </Route>
        <Route path="*" element={<Navigate replace to="/" />} />
      </Routes>
    </section>
  )
}

function BoundPanel({ repository, onBindingChanged, t }: {
  repository: GitHubRepository; onBindingChanged: () => void; t: Translate
}) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const patients = usePatients(repository.id, pathname.startsWith('/me'), onBindingChanged)
  return (
    <>
      <div className="health-main">
        <div className="health-width health-stack">
          <SyncFeedback bindingId={repository.id} t={t} />
          <Outlet context={patients} />
        </div>
      </div>
      {tabs.some(tab => tab.path === pathname) && (
        <nav className="health-nav" aria-label={t('navigation')}>
          <div className="health-width">
            {tabs.map(tab => <button type="button" key={tab.path} aria-current={pathname === tab.path ? 'page' : undefined}
              onClick={() => navigate(tab.path, { replace: true })}>{t(tab.title)}</button>)}
          </div>
        </nav>
      )}
    </>
  )
}

function Upload({ t }: { t: Translate }) {
  return (
    <div className="health-stack">
      {[['uploadFile', 'uploadFileHelp'], ['uploadFolder', 'uploadFolderHelp']].map(([name, description]) => (
        <section className="health-card health-stack" key={name}>
          <h2>{t(name)}</h2>
          <p className="health-muted">{t(description)}</p>
          <div className="health-actions"><button type="button" disabled>{`${t(name)} · ${t('unavailable')}`}</button></div>
        </section>
      ))}
    </div>
  )
}

function Me({ t }: { t: Translate }) {
  const navigate = useNavigate()
  const { data, failure } = useOutletContext<PatientView>()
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
        <button type="button" onClick={() => navigate('/github-binding', { state: { fromMe: true } })}>
          {t('githubBinding')} <span aria-hidden="true">›</span>
        </button>
      </section>
    </div>
  )
}

function PatientPage({ t }: { t: Translate }) {
  return <Patients t={t} view={useOutletContext<PatientView>()} />
}
