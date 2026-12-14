import React, { useEffect, useRef, useState } from 'react'
import type { DownloadProgress } from '@host/types'
import { Progress, RequestError } from '@client/components/Controls'
import { useModal } from '@client/hooks/useModal'
import type { Translate } from '@client/components/Controls'
import { bindingErrorMessage, useGithub } from '@client/store/github'
import { loadPatients } from '@client/store/patients'
import { GithubAuth } from './GithubAuth'
import { WorkspaceStep } from './WorkspaceStep'

type DisconnectTarget = 'pat' | 'repository'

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
  const [download, setDownload] = useState<DownloadProgress>()
  const [error, setError] = useState<string>()
  const { confirm } = useModal(t)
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

  async function bind(action: 'create' | 'download') {
    if (action === 'create') {
      const result = await confirm({ title: t('repoCreate'), content: t('repoConfirmPrivate') })
      if (result === 'cancel') return
    }
    return run(action === 'create' ? 'repoCreating' : 'repoDownloading', async () => {
      setDownload(undefined)
      await bindRepository(action, setDownload)
      void loadPatients()
      enterStep(3)
    })
  }

  async function confirmDisconnect(target: DisconnectTarget) {
    const result = await confirm({
      title: t(target === 'pat' ? 'disconnectPat' : 'disconnectRepository'),
      content: t('disconnectNotice'),
      confirmText: t('confirmDisconnect'),
      danger: true,
    })
    if (result === 'cancel') return
    return run('disconnecting', async () => {
      await (target === 'pat' ? disconnectPat() : disconnectRepository())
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
                <AntButton color="danger" fill="outline" disabled={!!busy} onClick={() => confirmDisconnect('pat')}>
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
                  <AntButton color="danger" fill="outline" disabled={!!busy} onClick={() => confirmDisconnect('repository')}>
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
                    onClick={() => bind(discovery.available ? 'download' : 'create')}>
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
        {busy === 'repoDownloading' ? (
          <div className="health-download">
            <p role="status">{download?.message ?? t(busy)}</p>
            <progress aria-label={t(busy)} max={100} value={download?.percent} />
          </div>
        ) : busy && <Progress label={t(busy)} />}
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

      <style>{styles}</style>
    </div>
  )
}

const styles = `
.health-panel {
  .health-download progress { width: 100%; accent-color: var(--adm-color-primary); }
  .health-step, .health-path { font-size: .875rem; }
  .health-path { overflow-wrap: anywhere; }
  .health-repository-details { margin: 0; font-size: .875rem; }
  .health-repository-details dt { color: var(--adm-color-text-secondary); }
  .health-repository-details dt:not(:first-child) { margin-top: 8px; }
  .health-repository-details dd { margin: 4px 0 0; overflow-wrap: anywhere; }
}
`
