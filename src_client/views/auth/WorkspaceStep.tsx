import React, { useEffect, useState } from 'react'
import type { WorkspaceRegistration, WorkspaceResult } from '@host/types'
import { reqCreateWorkspace, reqDeleteWorkspace, reqWorkspaceStatus } from '@client/api'
import { Progress, RequestError } from '@client/components/Controls'
import { useModal } from '@client/components/useModal'
import type { Translate } from '@client/components/Controls'
import { BindingRequestError, bindingErrorMessage } from '@client/store/github'

function unwrapWorkspace(result: WorkspaceResult) {
  if (result.ok === false) throw new BindingRequestError(result.error)
  return result.workspace
}

export function WorkspaceStep({ onDone, onBindingChanged, t }: {
  onDone: () => void; onBindingChanged: () => void; t: Translate
}) {
  const [workspace, setWorkspace] = useState<WorkspaceRegistration | null>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState<string>()
  const { confirm } = useModal(t)

  useEffect(() => { void load() }, [])

  async function load() {
    setError(undefined)
    setWorkspace(undefined)
    try {
      setWorkspace(unwrapWorkspace(await reqWorkspaceStatus()))
    } catch (failure) {
      setError(bindingErrorMessage(failure))
    }
  }

  function reload() {
    void load()
  }

  async function update(action: 'create' | 'delete') {
    if (busy) return
    if (action === 'delete') {
      const result = await confirm({ title: deleteTitle, content: t('workspaceDeleteNotice'), danger: true })
      if (result === 'cancel') return
    }
    setError(undefined)
    setBusy(action === 'create' ? 'workspaceCreating' : 'workspaceDeleting')
    try {
      const result = await (action === 'create'
        ? reqCreateWorkspace()
        : reqDeleteWorkspace(workspace.id))
      setWorkspace(unwrapWorkspace(result))
    } catch (failure) {
      setError(bindingErrorMessage(failure))
    } finally {
      setBusy(undefined)
    }
  }

  const retry = error === 'bindingChanged' ? onBindingChanged
    : error === 'workspaceChanged' || (error && workspace === undefined) ? reload : undefined
  const deleteTitle = t('workspaceDelete')

  return (
    <>
      {workspace && <p>{t('workspaceRegistered')} · <strong>{workspace.title}</strong></p>}
      {workspace === null && <p className="health-muted">{t('workspaceOptional')}</p>}
      {busy && <Progress label={t(busy)} />}
      {workspace === undefined && !error && <Progress label={t('workspaceLoading')} />}
      {error && <RequestError message={error} t={t} retry={retry} />}
      <div className="health-actions">
        {workspace === null && (
          <AntButton disabled={!!busy || error === 'bindingChanged'} onClick={() => update('create')}>
            {t('workspaceCreate')}
          </AntButton>
        )}
        {workspace?.canDelete && (
          <AntButton color="danger" fill="outline"
            disabled={!!busy || error === 'bindingChanged' || error === 'workspaceChanged'}
            onClick={() => update('delete')}>
            {deleteTitle}
          </AntButton>
        )}
        <AntButton color="primary" onClick={onDone}>{t('finishBinding')}</AntButton>
      </div>
    </>
  )
}
