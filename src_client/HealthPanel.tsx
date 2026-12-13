import React, { useCallback, useEffect } from 'react'
import { Link, MemoryRouter, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router'
import antdMobileCss from 'antd-mobile/bundle/style.css?inline'
import type { GitHubRepository } from '@host/types'
import { activateKeyboardAction } from './components/Controls'
import type { Translate } from './components/Controls'
import { SyncFeedback } from './components/SyncFeedback'
import { useGithub } from './store/github'
import { loadPatients, usePatients } from './store/patients'
import { BindingPage } from './views/auth/BindingPage'
import { Patients } from './views/Patients'
import { Startup } from './views/Startup'
import { TabMe } from './views/TabMe'
import { TabMedInfo } from './views/TabMedInfo'
import type { SessionNavigation } from './views/upload-med/AiSessions'
import { TabUploadMed } from './views/upload-med/TabUploadMed'
import css from './HealthPanel.css?inline'

const initialEntries = [{ pathname: '/', state: { enteringPanel: true } }]

const tabs = [
  { path: '/records', title: 'records' },
  { path: '/upload', title: 'upload' },
  { path: '/me', title: 'me' },
]

type HealthPanelProps = { t: Translate; sessionNavigation: SessionNavigation }

/** 健康管理面板入口，挂载页面路由和共享布局。 */
export function HealthPanel(props: HealthPanelProps) {
  return <MemoryRouter initialEntries={initialEntries}><HealthApp {...props} /></MemoryRouter>
}

function HealthApp({ t, sessionNavigation }: HealthPanelProps) {
  const location = useLocation()
  const navigate = useNavigate()
  const repository = useGithub(state => state.binding?.repository)
  const path = location.pathname
  const fromMe = path === '/github-binding' && !!location.state?.fromMe
  const onBindingChanged = useCallback(() => {
    navigate('/', { replace: true, state: { refresh: true } })
  }, [navigate])

  const title = tabs.find(tab => tab.path === path)?.title
    ?? (path === '/me/patients' ? 'patients' : path === '/github-binding' ? 'githubBinding' : 'panel')

  return (
    <section className="health-panel">
      <style>{antdMobileCss}</style>
      <style>{css}</style>
      <header className="health-header">
        <div className="health-width">
          {(path === '/me/patients' || fromMe) && (
            <AntButton className="health-back" fill="none" aria-label={t('back')} onClick={() => navigate(-1)}>
              <span aria-hidden="true">‹</span>
            </AntButton>
          )}
          <h1>{t(title)}</h1>
          {repository && <CurrentPatientLink key={repository.id} t={t} active={path === '/me/patients'} />}
        </div>
      </header>
      <Routes>
        <Route path="/" element={<Startup key={location.key} enteringPanel={!!location.state?.enteringPanel}
          refresh={!!location.state?.refresh} t={t} />} />
        <Route path="/github-binding" element={
          <BindingPage key={location.key} fromMe={fromMe} initialStep={location.state?.step ?? 1}
            onDone={() => navigate('/records', { replace: true })} onBindingChanged={onBindingChanged} t={t} />
        } />
        <Route element={repository ? <BoundPanel key={repository.id} repository={repository} t={t} />
          : <Navigate replace to="/" />}>
          <Route path="/records" element={<TabMedInfo t={t} />} />
          <Route path="/upload" element={<TabUploadMed bindingId={repository?.id} t={t} sessionNavigation={sessionNavigation} />} />
          <Route path="/me" element={<TabMe t={t} />} />
          <Route path="/me/patients" element={<Patients t={t} />} />
        </Route>
        <Route path="*" element={<Navigate replace to="/" />} />
      </Routes>
    </section>
  )
}

function CurrentPatientLink({ t, active }: { t: Translate; active: boolean }) {
  const { data, failure } = usePatients()
  useEffect(() => { void loadPatients() }, [])
  const label = t('currentPatient')
  const name = data ? data.current?.name ?? t('unboundPatient') : failure ? t('patients') : t('patientsLoading')

  return (
    <Link className="health-current-patient" to="/me/patients" replace={active}
      aria-current={active ? 'page' : undefined} title={`${label} · ${name}`}>
      <span>{label}</span>
      <strong>{name}</strong>
    </Link>
  )
}

function BoundPanel({ repository, t }: { repository: GitHubRepository; t: Translate }) {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  return (
    <>
      <div className="health-main">
        <div className="health-width health-stack">
          <Outlet />
        </div>
      </div>
      <SyncFeedback key={repository.id} t={t} />
      {tabs.some(tab => tab.path === pathname) && (
        <nav className="health-nav" aria-label={t('navigation')} onKeyDown={activateKeyboardAction}>
          <div className="health-width">
            <AntTabBar activeKey={pathname} onChange={path => navigate(path, { replace: true })} safeArea>
              {tabs.map(tab => (
                <AntTabBar.Item key={tab.path} title={t(tab.title)}
                  className="health-keyboard-action" tabIndex={0}
                  aria-current={pathname === tab.path ? 'page' : undefined} />
              ))}
            </AntTabBar>
          </div>
        </nav>
      )}
    </>
  )
}
