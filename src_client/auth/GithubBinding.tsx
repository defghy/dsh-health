import React, { useEffect, useState } from 'react'
import { Button } from 'antd-mobile'
import type { CleanupResult, GitHubRepository, GitHubUser } from '../../src_host/types'
import { reqGithubAuth, reqGithubRepository, reqWorkspace } from '../api'
import { ConfirmAction, Progress, RequestError } from '../Controls'
import type { Translate } from '../Controls'
import { GithubAuth } from './GithubAuth'

export interface BindingState {
  user: GitHubUser | null
  repository: GitHubRepository | null
  needsDisconnect: boolean
  cleanup: CleanupResult
}

export async function readBinding(): Promise<BindingState> {
  const auth = await reqGithubAuth({ action: 'status' })
  if (auth.ok === false) throw new BindingRequestError(auth.error)
  if (!auth.user) return { user: null, repository: null, needsDisconnect: auth.canDisconnect, cleanup: auth.cleanup ?? null }
  return readRepositoryBinding(auth.user)
}

async function readRepositoryBinding(user: GitHubUser): Promise<BindingState> {
  const result = await reqGithubRepository({ action: 'status' })
  if (result.ok === false) throw new BindingRequestError(result.error)
  if (result.action !== 'status') throw new Error('Unexpected repository status')
  return { user, repository: result.repository, needsDisconnect: result.needsDisconnect, cleanup: result.cleanup }
}

export class BindingRequestError extends Error {
  constructor(readonly messageKey: string) {
    super(messageKey)
  }
}

export function GithubBinding({ t, binding, onBinding, onDone, onBindingChanged, fromMe }: {
  t: Translate
  binding: BindingState
  onBinding: (value: BindingState) => void
  onDone: () => void
  onBindingChanged: () => void
  fromMe: boolean
}) {
  const { user, repository, cleanup, needsDisconnect } = binding
  const [busy, setBusy] = useState<string>()
  const [pendingUser, setPendingUser] = useState<GitHubUser>()
  const [error, setError] = useState<string>()
  const [confirmation, setConfirmation] = useState<'pat' | 'repository' | 'create'>()
  const [available, setAvailable] = useState<boolean>()
  const [discoveryError, setDiscoveryError] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  const [workspace, setWorkspace] = useState<{ id: string; title: string } | null>()
  const [workspaceError, setWorkspaceError] = useState<string>()
  const [workspaceAttempt, setWorkspaceAttempt] = useState(0)
  const login = user?.login
  const bindingId = repository?.id

  useEffect(() => {
    if (!login || bindingId || needsDisconnect) return
    let active = true
    setAvailable(undefined)
    setDiscoveryError(undefined)
    void reqGithubRepository({ action: 'find' }).then(result => {
      if (!active) return
      if (result.ok === false) setDiscoveryError(result.error)
      else if (result.action === 'find') setAvailable(result.available)
      else setDiscoveryError('connectionError')
    }).catch(() => { if (active) setDiscoveryError('connectionError') })
    return () => { active = false }
  }, [login, bindingId, needsDisconnect, attempt])

  useEffect(() => {
    if (!bindingId) return
    let active = true
    setWorkspace(undefined)
    setWorkspaceError(undefined)
    void reqWorkspace({ action: 'status', bindingId }).then(result => {
      if (!active) return
      if (result.ok === false) {
        if (result.error === 'bindingChanged') onBindingChanged()
        else setWorkspaceError(result.error)
      } else setWorkspace(result.workspace)
    }).catch(() => { if (active) setWorkspaceError('connectionError') })
    return () => { active = false }
  }, [bindingId, workspaceAttempt, onBindingChanged])

  async function run(label: string, operation: () => Promise<void>) {
    setBusy(label)
    setError(undefined)
    setConfirmation(undefined)
    try {
      await operation()
    } catch (failure) {
      setError(failure instanceof BindingRequestError ? failure.messageKey : 'connectionError')
    } finally {
      setBusy(undefined)
    }
  }

  async function authorize(pat: string) {
    await run('authorizing', async () => {
      const result = await reqGithubAuth({ action: 'authorize', pat })
      if (result.ok === false) throw new BindingRequestError(result.error)
      if (!result.user) throw new BindingRequestError('invalidPat')
      setPendingUser(result.user)
      onBinding(await readRepositoryBinding(result.user))
      setPendingUser(undefined)
    })
  }

  async function retryRepositoryStatus() {
    await run('loading', async () => {
      onBinding(await readRepositoryBinding(pendingUser))
      setPendingUser(undefined)
    })
  }

  async function bind(action: 'create' | 'download') {
    await run(action === 'create' ? 'repoCreating' : 'repoDownloading', async () => {
      const result = await reqGithubRepository({ action, fullName: `${login}/health` })
      if (result.ok === false) {
        if (result.cleanup) onBinding({ ...binding, cleanup: result.cleanup })
        throw new BindingRequestError(action === 'create' && result.error === 'repoAccessDenied' ? 'repoCreateAccessDenied' : result.error)
      }
      if (result.action !== 'create' && result.action !== 'download') throw new Error('Unexpected binding result')
      onBinding({ ...binding, repository: result.repository, needsDisconnect: false, cleanup: null })
    })
  }

  async function createWorkspace() {
    await run('workspaceCreating', async () => {
      const result = await reqWorkspace({ action: 'create', bindingId })
      if (result.ok === false) throw new BindingRequestError(result.error)
      setWorkspaceError(undefined)
      setWorkspace(result.workspace)
    })
  }

  async function disconnect(target: 'pat' | 'repository') {
    await run('disconnecting', async () => {
      const result = target === 'pat'
        ? await reqGithubAuth({ action: 'disconnect', bindingId })
        : await reqGithubRepository({ action: 'disconnect', bindingId })
      if (result.ok === false) {
        if (result.error === 'bindingChanged') {
          onBindingChanged()
          return
        }
        throw new BindingRequestError(result.error)
      }
      if ('action' in result && result.action !== 'disconnect') throw new Error('Unexpected disconnect result')
      setPendingUser(undefined)
      onBinding({ user: target === 'pat' ? null : user, repository: null, needsDisconnect: false, cleanup: result.cleanup ?? null })
      setAvailable(undefined)
      setWorkspace(undefined)
      setAttempt(value => value + 1)
    })
  }

  async function retryCleanup() {
    await run('cleaningUp', async () => {
      const result = await reqGithubRepository({ action: 'retryCleanup' })
      if (result.ok === false) throw new BindingRequestError(result.error)
      if (result.action !== 'retryCleanup') throw new Error('Unexpected cleanup result')
      onBinding({ ...binding, cleanup: result.cleanup })
    })
  }

  const step = !user ? 1 : !repository ? 2 : 3
  const showWorkspaceStatus = workspace === undefined && !workspaceError
  return (
    <div className="health-stack">
      <section className="health-card health-stack">
        <p className="health-muted health-step" aria-live="polite">{t(`bindingStep${step}`)}</p>
        {user && <p>{t('authorized')} <strong>@{login}</strong></p>}
        {step === 1 && !pendingUser && <GithubAuth t={t} busy={!!busy} onAuthorize={authorize} />}
        {pendingUser && <p>{t('authorized')} <strong>@{pendingUser.login}</strong></p>}
        {step === 2 && (
          <>
            <h2>{login}/health</h2>
            {needsDisconnect ? <RequestError message="bindingRequiresDisconnect" t={t} /> : (
              discoveryError ? <RequestError message={discoveryError} retry={() => setAttempt(value => value + 1)} t={t} />
                : available === undefined ? <Progress label={t('repoFinding')} />
                  : <div className="health-stack">
                      <p className="health-muted">{t(available ? 'repoAvailable' : 'repoMissing')}</p>
                      <div className="health-actions">
                        <button type="button" className="health-primary" disabled={!!busy || !!cleanup}
                          onClick={() => available ? void bind('download') : setConfirmation('create')}>
                          {t(available ? 'repoDownload' : 'repoCreate')}
                        </button>
                      </div>
                    </div>
            )}
          </>
        )}
        {step === 3 && (
          <>
            <h2>{repository.fullName}</h2>
            <p className="health-path">{repository.localProjectPath}</p>
            {showWorkspaceStatus && <p role="status">{t('workspaceLoading')}</p>}
            {workspaceError && <RequestError message={workspaceError} t={t} retry={() => setWorkspaceAttempt(value => value + 1)} />}
            {workspace ? <p>{t('workspaceRegistered')} · <strong>{workspace.title}</strong></p> : (
              <p className="health-muted">{t('workspaceOptional')}</p>
            )}
            <div className="health-actions">
              {!workspace && !showWorkspaceStatus && (
                <button type="button" className="health-primary" disabled={!!busy} onClick={createWorkspace}>{t('workspaceCreate')}</button>
              )}
              <button type="button" className={workspace ? 'health-primary' : undefined} disabled={!!busy} onClick={onDone}>
                {t(fromMe ? 'returnToMe' : workspace ? 'finishBinding' : 'skipWorkspace')}
              </button>
            </div>
          </>
        )}
        {busy && <Progress label={t(busy)} />}
        {error && <RequestError message={error} retry={pendingUser ? retryRepositoryStatus : undefined} t={t} />}
      </section>

      {cleanup && (
        <section className="health-card health-stack" role="status">
          <p>{t(cleanup.state === 'workspaceFailed' ? 'cleanupWorkspaceFailed' : 'cleanupDirectoryFailed')}</p>
          <p className="health-path">{cleanup.path}</p>
          <div className="health-actions"><button type="button" disabled={!!busy} onClick={retryCleanup}>{t('retryCleanup')}</button></div>
        </section>
      )}

      {(user || needsDisconnect || pendingUser || error === 'bindingRequiresDisconnect') && (
        <div className="health-actions">
          {(repository || (user && needsDisconnect)) && (
            <Button color="danger" disabled={!!busy} onClick={() => setConfirmation('repository')}>
              {t('disconnectRepository')}
            </Button>
          )}
          <button type="button" disabled={!!busy} onClick={() => setConfirmation('pat')}>{t('disconnectPat')}</button>
        </div>
      )}

      {confirmation && (
        <ConfirmAction
          title={t(confirmation === 'create' ? 'repoCreate' : confirmation === 'pat' ? 'disconnectPat' : 'disconnectRepository')}
          confirm={t(confirmation === 'create' ? 'repoCreate' : 'confirmDisconnect')}
          onCancel={() => setConfirmation(undefined)}
          onConfirm={() => confirmation === 'create' ? void bind('create') : void disconnect(confirmation)}
          danger={confirmation !== 'create'}
          t={t}
        >{t(confirmation === 'create' ? 'repoConfirmPrivate' : 'disconnectNotice')}</ConfirmAction>
      )}
    </div>
  )
}
