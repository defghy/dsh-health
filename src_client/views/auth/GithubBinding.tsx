import React, { useEffect, useRef, useState } from 'react'
import { useApp } from '@client/global'
import type { DownloadProgress } from '@host/types'
import { Progress, RequestError } from '@client/components/Controls'
import { useModal } from '@client/hooks/useModal'
import { BindingRequestError, bindingErrorMessage, useGithub } from '@client/store/github'
import { loadPatients } from '@client/store/patients'
import { GithubAuth } from './GithubAuth'
import { WorkspaceStep } from './WorkspaceStep'

const downloadLabel = '正在下载并配置仓库…'
const stepTitles = {
  1: '第 1 步 · PAT 授权',
  2: '第 2 步 · 绑定仓库',
  3: '第 3 步 · 工作区登记（可选）',
}

type DisconnectTarget = 'pat' | 'repository'

export function GithubBinding({ initialStep, onDone, onBindingChanged }: {
  initialStep: 1 | 2
  onDone: () => void
  onBindingChanged: () => void
}) {
  const { t } = useApp()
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
  const [error, setError] = useState<{ message: string; detail?: string }>()
  const { confirm } = useModal()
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
      setError({ message, detail: failure instanceof BindingRequestError ? failure.detail : undefined })
    } finally {
      setBusy(undefined)
    }
  }

  function authorize(pat: string) {
    return run('正在验证 PAT…', async () => {
      await authorizePat(pat)
      // The PAT write resets repositoryChecked, so step 2 must re-read the binding.
      enterStep(2, true)
    })
  }

  async function bind(action: 'create' | 'download') {
    if (action === 'create') {
      const result = await confirm({ title: t(`新建`), content: t(`将在当前 GitHub 账号下创建私有 health 仓库。创建需要 PAT 的仓库管理权限。`) })
      if (result === 'cancel') return
    }
    return run(action === 'create' ? '正在创建并初始化仓库…' : downloadLabel, async () => {
      setDownload(undefined)
      await bindRepository(action, setDownload)
      void loadPatients()
      enterStep(3)
    })
  }

  async function confirmDisconnect(target: DisconnectTarget) {
    const result = await confirm({
      title: t(target === 'pat' ? '解除绑定' : '换 repo'),
      content: t(`Host 会先停止当前解析，再尝试删除本地仓库，包括尚未同步的变更。GitHub 提交历史和 DSH 会话历史会保留。`),
      confirmText: t(`确认解绑`),
      danger: true,
    })
    if (result === 'cancel') return
    return run('正在解除绑定…', async () => {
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
        <p ref={stepHeading} className="health-muted health-step" tabIndex={-1}>{t(stepTitles[step])}</p>
        {step === 1 && (
          user ? (
            <>
              <p>{t(`已授权`)} <strong>@{user.login}</strong></p>
              <div className="health-actions">
                <AntButton color="danger" fill="outline" disabled={!!busy} onClick={() => confirmDisconnect('pat')}>
                  {t(`解除绑定`)}
                </AntButton>
                <AntButton color="primary" disabled={!!busy} onClick={() => enterStep(2)}>{t(`继续`)}</AntButton>
              </div>
            </>
          ) : <GithubAuth busy={!!busy} onAuthorize={authorize} />
        )}
        {step === 2 && (
          <>
            {repository ? (
              <dl className="health-repository-details">
                <dt>{t(`health 远程仓库地址`)}</dt>
                <dd><a href={remoteRepositoryUrl} target="_blank" rel="noreferrer">{remoteRepositoryUrl}</a></dd>
                <dt>{t(`项目本地地址`)}</dt>
                <dd>{repository.localProjectPath}</dd>
              </dl>
            ) : <h2>{fixedRepository}</h2>}
            {canChangeRepository ? (
              <>
                {!repository && !error && <RequestError message="bindingRequiresDisconnect" />}
                <div className="health-actions">
                  <AntButton color="danger" fill="outline" disabled={!!busy} onClick={() => confirmDisconnect('repository')}>
                    {t(`换 repo`)}
                  </AntButton>
                  {repository && <AntButton color="primary" disabled={!!busy}
                    onClick={() => enterStep(3)}>{t(`继续`)}</AntButton>}
                </div>
              </>
            ) : discovery?.error ? (
              <RequestError message={discovery.error} retry={recover(discovery.error) ?? retryLookup} />
            ) : discovery?.available === undefined ? (
              !busy && <Progress label={t(repositoryChecked ? '正在查找 health 仓库…' : '正在检查仓库绑定…')} />
            ) : (
              <>
                <p className="health-muted">{t(discovery.available ? '找到 health 仓库，可以下载到本地。' : '未找到可访问的 health 仓库。可以检查 PAT 的仓库访问权限，或创建私有仓库。')}</p>
                <div className="health-actions">
                  <AntButton color="primary" disabled={!!busy}
                    onClick={() => bind(discovery.available ? 'download' : 'create')}>
                    {t(discovery.available ? '选择' : '新建')}
                  </AntButton>
                </div>
              </>
            )}
          </>
        )}
        {step === 3 && repository && (
          <WorkspaceStep key={repository.id} onDone={onDone}
            onBindingChanged={onBindingChanged} />
        )}
        {busy === downloadLabel ? (
          <div className="health-download">
            <p role="status">{download?.message ?? t(busy)}</p>
            <progress aria-label={t(busy)} max={100} value={download?.percent} />
          </div>
        ) : busy && <Progress label={t(busy)} />}
        {error && <RequestError message={error.message} detail={error.detail} retry={recover(error.message)} />}
      </AntCard>

      {cleanup && (
        <AntCard className="health-card" bodyClassName="health-stack">
          <div className="health-stack" role="status">
            <p>{t(cleanup.state === 'workspaceFailed' ? '已解除绑定，工作区登记暂时无法移除。请重试清理。' : '已解除绑定，本地仓库目录清理失败。')}</p>
            <p className="health-path">{cleanup.path}</p>
          </div>
          <div className="health-actions">
            <AntButton disabled={!!busy} onClick={() => run('正在清理本地仓库…', retryCleanup)}>{t(`重试本地清理`)}</AntButton>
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
