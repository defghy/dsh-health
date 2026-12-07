import React, { useEffect, useState } from 'react'
import type { WorkspaceRegistration, WorkspaceRequest } from '../../../src_host/types'
import { reqWorkspace } from '../../api'
import { ConfirmAction, Progress, RequestError } from '../../components/Controls'
import type { Translate } from '../../components/Controls'
import { BindingRequestError, bindingErrorMessage } from '../../store/github'

async function requestWorkspace(payload: WorkspaceRequest) {
  const result = await reqWorkspace(payload)
  if (result.ok === false) throw new BindingRequestError(result.error)
  return result.workspace
}

export function WorkspaceStep({ bindingId, onDone, onBindingChanged, t }: {
  bindingId: string; onDone: () => void; onBindingChanged: () => void; t: Translate
}) {
  const [workspace, setWorkspace] = useState<WorkspaceRegistration | null>()
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  const [confirmDelete, setConfirmDelete] = useState(false)

  useEffect(() => {
    let active = true
    void requestWorkspace({ action: 'status', bindingId }).then(result => {
      if (active) setWorkspace(result)
    }).catch(failure => {
      if (active) setError(bindingErrorMessage(failure))
    })
    return () => { active = false }
  }, [attempt, bindingId])

  function reload() {
    setError(undefined)
    setWorkspace(undefined)
    setAttempt(value => value + 1)
  }

  async function update(action: 'create' | 'delete') {
    if (busy) return
    setConfirmDelete(false)
    setError(undefined)
    setBusy(action === 'create' ? 'workspaceCreating' : 'workspaceDeleting')
    try {
      setWorkspace(await requestWorkspace(action === 'create'
        ? { action, bindingId }
        : { action, bindingId, workspaceId: workspace.id }))
    } catch (failure) {
      setError(bindingErrorMessage(failure))
    } finally {
      setBusy(undefined)
    }
  }

  const retry = error === 'bindingChanged' ? onBindingChanged
    : error === 'workspaceChanged' || (error && workspace === undefined) ? reload : undefined

  return (
    <>
      {workspace && <p>{t('workspaceRegistered')} · <strong>{workspace.title}</strong></p>}
      {workspace === null && <p className="health-muted">{t('workspaceOptional')}</p>}
      {busy && <Progress label={t(busy)} />}
      {workspace === undefined && !error && <Progress label={t('workspaceLoading')} />}
      {error && <RequestError message={error} t={t} retry={retry} />}
      <div className="health-actions">
        {workspace === null && (
          <button type="button" disabled={!!busy || error === 'bindingChanged'} onClick={() => update('create')}>
            {t('workspaceCreate')}
          </button>
        )}
        {workspace?.canDelete && (
          <button type="button" className="health-danger"
            disabled={!!busy || error === 'bindingChanged' || error === 'workspaceChanged'} onClick={() => setConfirmDelete(true)}>
            {t('workspaceDelete')}
          </button>
        )}
        <button type="button" className="health-primary" onClick={onDone}>{t('finishBinding')}</button>
      </div>
      {confirmDelete && (
        <ConfirmAction title={t('workspaceDelete')} confirm={t('workspaceDelete')}
          onCancel={() => setConfirmDelete(false)} onConfirm={() => update('delete')} t={t}>
          {t('workspaceDeleteNotice')}
        </ConfirmAction>
      )}
    </>
  )
}
