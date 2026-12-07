import React, { useCallback } from 'react'
import { MemoryRouter, Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router'
import antdMobileCss from 'antd-mobile/bundle/style.css?inline'
import type { GitHubRepository } from '../src_host/types'
import type { Translate } from './components/Controls'
import { SyncFeedback } from './components/SyncFeedback'
import { useGithub } from './store/github'
import { usePatients } from './usePatients'
import { BindingPage } from './views/auth/BindingPage'
import { Patients } from './views/Patients'
import { Startup } from './views/Startup'
import { TabMe } from './views/TabMe'
import { TabMedInfo } from './views/TabMedInfo'
import { TabUploadMed } from './views/TabUploadMed'
import css from './HealthPanel.css?inline'

const initialEntries = [{ pathname: '/', state: { enteringPanel: true } }]

const tabs = [
  { path: '/records', title: 'records' },
  { path: '/upload', title: 'upload' },
  { path: '/me', title: 'me' },
]

/** 健康管理面板入口，挂载页面路由和共享布局。 */
export function HealthPanel({ t }: { t: Translate }) {
  return <MemoryRouter initialEntries={initialEntries}><HealthApp t={t} /></MemoryRouter>
}

function HealthApp({ t }: { t: Translate }) {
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
            <button type="button" aria-label={t('back')} onClick={() => navigate(-1)}><span aria-hidden="true">‹</span></button>
          )}
          <h1>{t(title)}</h1>
        </div>
      </header>
      <Routes>
        <Route path="/" element={<Startup key={location.key} enteringPanel={!!location.state?.enteringPanel}
          refresh={!!location.state?.refresh} t={t} />} />
        <Route path="/github-binding" element={
          <BindingPage key={location.key} fromMe={fromMe} initialStep={location.state?.step ?? 1}
            onDone={() => navigate('/records', { replace: true })} onBindingChanged={onBindingChanged} t={t} />
        } />
        <Route element={repository ? <BoundPanel key={repository.id} repository={repository} t={t} onBindingChanged={onBindingChanged} />
          : <Navigate replace to="/" />}>
          <Route path="/records" element={<TabMedInfo t={t} />} />
          <Route path="/upload" element={<TabUploadMed t={t} />} />
          <Route path="/me" element={<TabMe t={t} />} />
          <Route path="/me/patients" element={<Patients t={t} />} />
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
