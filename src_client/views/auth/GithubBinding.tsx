import React, { useEffect, useRef, useState } from 'react'
import { Progress, RequestError } from '@client/components/Controls'
import type { Translate } from '@client/components/Controls'
import { bindingErrorMessage, useGithub } from '@client/store/github'
import { loadPatients } from '@client/store/patients'
import { GithubAuth } from './GithubAuth'
import { WorkspaceStep } from './WorkspaceStep'

type Confirmation = { target: 'pat' | 'repository'; bindingId?: string | null } | { target: 'create' }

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
  const stepHeading = useRef<HTMLParagraphElement>(null)
  // Skips the commit for the mount render: entering the page must not steal focus.
  const mounted = useRef(false)
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const [confirmation, setConfirmation] = useState<Confirmation>()
  const confirmationTitle = confirmation && t(confirmation.target === 'create' ? 'repoCreate'
    : confirmation.target === 'pat' ? 'disconnectPat' : 'disconnectRepository')
  const [requiresDisconnect, setRequiresDisconnect] = useState(false)
  const [discovery, setDiscovery] = useState<{ available?: boolean; error?: string }>()
  const lookupVersion = useRef(0)
  const fixedRepository = `${user?.login}/health`
  const remoteRepositoryUrl = repository ? `https://github.com/${repository.fullName}` : undefined

  // Arriving directly on step 2 is the only lookup the mount has to start;
  // every later lookup is started by the action that leads into step 2.
  useEffect(() => {
    if (initialStep === 2) void lookupRepository()
  }, [])

  // The heading is always mounted, so moving focus to it is what makes a screen
  // reader announce the new step. This has to run after the commit: inside a
  // handler the node is reused and still carries the previous step's text, which
  // is exactly what the screen reader would read out.
  useEffect(() => {
    if (!mounted.current) { mounted.current = true; return }
    stepHeading.current?.focus()
  }, [step])

  async function lookupRepository(reread = false) {
    const version = ++lookupVersion.current
    setDiscovery(undefined)
    try {
      // A read may reveal an existing repository or a pending cleanup, in which
      // case there is nothing left to discover.
      const state = reread || !repositoryChecked ? await readRepositoryBinding() : binding
      if (version !== lookupVersion.current) return
      if (state.repository || state.needsDisconnect) return
      const available = await findRepository()
      if (version === lookupVersion.current) setDiscovery({ available })
    } catch (failure) {
      if (version === lookupVersion.current) setDiscovery({ error: bindingErrorMessage(failure) })
    }
  }

  // The only way to change step, so every transition gets the same focus handling.
  function enterStep(next: 2 | 3, reread = false) {
    setError(undefined)
    setStep(next)
    if (next === 2) void lookupRepository(reread)
  }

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
      // The PAT write resets repositoryChecked, so step 2 must re-read the binding.
      enterStep(2, true)
    })
  }

  function bind(action: 'create' | 'download') {
    return run(action === 'create' ? 'repoCreating' : 'repoDownloading', async () => {
      await bindRepository(action)
      void loadPatients()
      enterStep(3)
    })
  }

  function disconnect({ target, bindingId }: Exclude<Confirmation, { target: 'create' }>) {
    return run('disconnecting', async () => {
      await (target === 'pat' ? disconnectPat(bindingId) : disconnectRepository(bindingId))
      setRequiresDisconnect(false)
      // Freeing the conflicting repository reopens step 2 discovery with fresh state.
      if (target === 'repository') await lookupRepository(true)
    })
  }

  function retryLookup() {
    void lookupRepository()
  }

  function recover(message: string) {
    return message === 'bindingChanged' || (step === 2 && message === 'invalidPat') ? onBindingChanged : undefined
  }

  const canChangeRepository = !!(repository || needsDisconnect || requiresDisconnect)
  return (
    <div className="health-stack">
      <AntCard className="health-card" bodyClassName="health-stack">
        <p ref={stepHeading} className="health-muted health-step" tabIndex={-1}>{t(`bindingStep${step}`)}</p>
        {step === 1 && (
          user ? (
            <>
              <p>{t('authorized')} <strong>@{user.login}</strong></p>
              <div className="health-actions">
                <AntButton color="danger" fill="outline" disabled={!!busy} onClick={() => setConfirmation({ target: 'pat', bindingId: binding.disconnectBindingId })}>
                  {t('disconnectPat')}
                </AntButton>
                <AntButton color="primary" disabled={!!busy} onClick={() => enterStep(2)}>{t('continueBinding')}</AntButton>
              </div>
            </>
          ) : <GithubAuth t={t} busy={!!busy} onAuthorize={authorize} />
        )}
        {step === 2 && (
          <>
            {repository ? (
              <dl className="health-repository-details">
                <dt>{t('repoRemoteUrl')}</dt>
                <dd><a href={remoteRepositoryUrl} target="_blank" rel="noreferrer">{remoteRepositoryUrl}</a></dd>
                <dt>{t('repoLocalPath')}</dt>
                <dd>{repository.localProjectPath}</dd>
              </dl>
            ) : <h2>{fixedRepository}</h2>}
            {canChangeRepository ? (
              <>
                {!repository && !error && <RequestError message="bindingRequiresDisconnect" t={t} />}
                <div className="health-actions">
                  <AntButton color="danger" fill="outline" disabled={!!busy} onClick={() => setConfirmation({ target: 'repository', bindingId: binding.disconnectBindingId })}>
                    {t('disconnectRepository')}
                  </AntButton>
                  {repository && <AntButton color="primary" disabled={!!busy}
                    onClick={() => enterStep(3)}>{t('continueBinding')}</AntButton>}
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
                  <AntButton color="primary" disabled={!!busy}
                    onClick={() => discovery.available ? void bind('download') : setConfirmation({ target: 'create' })}>
                    {t(discovery.available ? 'repoDownload' : 'repoCreate')}
                  </AntButton>
                </div>
              </>
            )}
          </>
        )}
        {step === 3 && repository && (
          <WorkspaceStep key={repository.id} onDone={onDone}
            onBindingChanged={onBindingChanged} t={t} />
        )}
        {busy && <Progress label={t(busy)} />}
        {error && <RequestError message={error} retry={recover(error)} t={t} />}
      </AntCard>

      {cleanup && (
        <AntCard className="health-card" bodyClassName="health-stack">
          <div className="health-stack" role="status">
            <p>{t(cleanup.state === 'workspaceFailed' ? 'cleanupWorkspaceFailed' : 'cleanupDirectoryFailed')}</p>
            <p className="health-path">{cleanup.path}</p>
          </div>
          <div className="health-actions">
            <AntButton disabled={!!busy} onClick={() => run('cleaningUp', retryCleanup)}>{t('retryCleanup')}</AntButton>
          </div>
        </AntCard>
      )}

      {confirmation && (
        <AntDialog
          visible
          aria-label={confirmationTitle}
          title={confirmationTitle}
          content={<p>{t(confirmation.target === 'create' ? 'repoConfirmPrivate' : 'disconnectNotice')}</p>}
          actions={[[
            { key: 'cancel', text: t('cancel'), className: 'health-dialog-cancel', onClick: () => setConfirmation(undefined) },
            {
              key: 'confirm', text: t(confirmation.target === 'create' ? 'repoCreate' : 'confirmDisconnect'),
              danger: confirmation.target !== 'create', bold: true,
              onClick: () => confirmation.target === 'create' ? void bind('create') : void disconnect(confirmation),
            },
          ]]}
        />
      )}
      <style>{styles}</style>
    </div>
  )
}

const styles = `
.health-panel {
  .health-step, .health-path { font-size: .875rem; }
  .health-path { overflow-wrap: anywhere; }
  .health-repository-details { margin: 0; font-size: .875rem; }
  .health-repository-details dt { color: var(--adm-color-text-secondary); }
  .health-repository-details dt:not(:first-child) { margin-top: 8px; }
  .health-repository-details dd { margin: 4px 0 0; overflow-wrap: anywhere; }
}
`
