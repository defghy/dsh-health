import React, { useEffect, useRef, useState } from 'react'
import { ConfirmAction, Progress, RequestError } from '../../Controls'
import type { Translate } from '../../Controls'
import { bindingErrorMessage, useGithub } from '../../store/github'
import { GithubAuth } from './GithubAuth'
import { WorkspaceStep } from './WorkspaceStep'

type Confirmation = 'pat' | 'repository' | 'create'

export function GithubBinding({ t, initialStep, onDone, onBindingChanged }: {
  t: Translate
  initialStep: 1 | 2
  onDone: () => void
  onBindingChanged: () => void
}) {
  const binding = useGithub(state => state.binding)
  const authorizePat = useGithub(state => state.authorizePat)
  const readRepositoryBinding = useGithub(state => state.readRepositoryBinding)
  const findRepository = useGithub(state => state.findRepository)
  const bindRepository = useGithub(state => state.bindRepository)
  const disconnectPat = useGithub(state => state.disconnectPat)
  const disconnectRepository = useGithub(state => state.disconnectRepository)
  const retryCleanup = useGithub(state => state.retryCleanup)
  const { user, repository, repositoryChecked, cleanup, needsDisconnect } = binding
  const [step, setStep] = useState<1 | 2 | 3>(initialStep)
  const lastStep = useRef<1 | 2 | 3>(initialStep)
  const stepHeading = useRef<HTMLParagraphElement>(null)
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const [confirmation, setConfirmation] = useState<Confirmation>()
  const [requiresDisconnect, setRequiresDisconnect] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [lookup, setLookup] = useState<{ binding: typeof binding; attempt: number; available?: boolean; error?: string }>()
  const discovery = lookup?.binding === binding && lookup.attempt === attempt ? lookup : undefined
  const fixedRepository = `${user?.login}/health`

  useEffect(() => {
    if (step !== 2 || !user || repository || needsDisconnect || requiresDisconnect) return
    let active = true
    if (repositoryChecked) {
      void findRepository().then(available => {
        if (active) setLookup({ binding, attempt, available })
      }).catch(failure => {
        if (active) setLookup({ binding, attempt, error: bindingErrorMessage(failure) })
      })
    } else {
      void readRepositoryBinding().catch(failure => {
        if (active) setLookup({ binding, attempt, error: bindingErrorMessage(failure) })
      })
    }
    return () => { active = false }
  }, [attempt, binding, findRepository, needsDisconnect, readRepositoryBinding, repository, repositoryChecked, requiresDisconnect, step, user])

  useEffect(() => {
    if (lastStep.current !== step) {
      stepHeading.current?.focus()
      lastStep.current = step
    }
  }, [step])

  async function run(label: string, operation: () => Promise<void>) {
    if (busy) return
    setBusy(label)
    setError(undefined)
    setConfirmation(undefined)
    try {
      await operation()
    } catch (failure) {
      const message = bindingErrorMessage(failure)
      if (step === 2 && message === 'bindingRequiresDisconnect') setRequiresDisconnect(true)
      setError(message)
    } finally {
      setBusy(undefined)
    }
  }

  function authorize(pat: string) {
    return run('authorizing', async () => {
      await authorizePat(pat)
      setStep(2)
    })
  }

  function bind(action: 'create' | 'download') {
    return run(action === 'create' ? 'repoCreating' : 'repoDownloading', async () => {
      await bindRepository(action)
      setStep(3)
    })
  }

  function disconnect(target: 'pat' | 'repository') {
    return run('disconnecting', async () => {
      await (target === 'pat' ? disconnectPat() : disconnectRepository())
      setRequiresDisconnect(false)
    })
  }

  function advance(next: 2 | 3) {
    setError(undefined)
    setStep(next)
  }

  function retryLookup() {
    setAttempt(value => value + 1)
  }

  function recover(message: string) {
    return message === 'bindingChanged' || (step === 2 && message === 'invalidPat') ? onBindingChanged : undefined
  }

  const canChangeRepository = !!(repository || needsDisconnect || requiresDisconnect)
  return (
    <div className="health-stack">
      <section className="health-card health-stack">
        <p ref={stepHeading} className="health-muted health-step" tabIndex={-1}>{t(`bindingStep${step}`)}</p>
        {step === 1 && (
          <>
            {user ? <p>{t('authorized')} <strong>@{user.login}</strong></p>
              : <GithubAuth t={t} busy={!!busy} onAuthorize={authorize} />}
            {!user && needsDisconnect && <p className="health-muted">{t('savedAuthorizationExpired')}</p>}
            {(user || needsDisconnect || error === 'bindingRequiresDisconnect') && (
              <div className="health-actions">
                <button type="button" className="health-danger" disabled={!!busy} onClick={() => setConfirmation('pat')}>
                  {t('disconnectPat')}
                </button>
                {user && <button type="button" className="health-primary" disabled={!!busy}
                  onClick={() => advance(2)}>{t('continueBinding')}</button>}
              </div>
            )}
          </>
        )}
        {step === 2 && (
          <>
            <h2>{repository?.fullName ?? fixedRepository}</h2>
            {canChangeRepository ? (
              <>
                {repository ? <p className="health-path">{repository.localProjectPath}</p>
                  : !error && <RequestError message="bindingRequiresDisconnect" t={t} />}
                <div className="health-actions">
                  <button type="button" className="health-danger" disabled={!!busy} onClick={() => setConfirmation('repository')}>
                    {t('disconnectRepository')}
                  </button>
                  {repository && <button type="button" className="health-primary" disabled={!!busy}
                    onClick={() => advance(3)}>{t('continueBinding')}</button>}
                </div>
              </>
            ) : discovery?.error ? (
              <RequestError message={discovery.error} retry={recover(discovery.error) ?? retryLookup} t={t} />
            ) : discovery?.available === undefined ? (
              !busy && <Progress label={t(repositoryChecked ? 'repoFinding' : 'repoChecking')} />
            ) : (
              <>
                <p className="health-muted">{t(discovery.available ? 'repoAvailable' : 'repoMissing')}</p>
                <div className="health-actions">
                  <button type="button" className="health-primary" disabled={!!busy || !!cleanup}
                    onClick={() => discovery.available ? void bind('download') : setConfirmation('create')}>
                    {t(discovery.available ? 'repoDownload' : 'repoCreate')}
                  </button>
                </div>
              </>
            )}
          </>
        )}
        {step === 3 && repository && (
          <WorkspaceStep key={repository.id} bindingId={repository.id} onDone={onDone}
            onBindingChanged={onBindingChanged} t={t} />
        )}
        {busy && <Progress label={t(busy)} />}
        {error && <RequestError message={error} retry={recover(error)} t={t} />}
      </section>

      {cleanup && (
        <section className="health-card health-stack" role="status">
          <p>{t(cleanup.state === 'workspaceFailed' ? 'cleanupWorkspaceFailed' : 'cleanupDirectoryFailed')}</p>
          <p className="health-path">{cleanup.path}</p>
          <div className="health-actions">
            <button type="button" disabled={!!busy} onClick={() => run('cleaningUp', retryCleanup)}>{t('retryCleanup')}</button>
          </div>
        </section>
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
