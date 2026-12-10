import React, { useEffect, useState } from 'react'
import type { WorkspaceRegistration, WorkspaceResult } from '../../../src_host/types'
import { reqCreateWorkspace, reqDeleteWorkspace, reqWorkspaceStatus } from '../../api'
import { Progress, RequestError } from '../../components/Controls'
import type { Translate } from '../../components/Controls'
import { BindingRequestError, bindingErrorMessage } from '../../store/github'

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
  const [confirmDelete, setConfirmDelete] = useState(false)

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
    setConfirmDelete(false)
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
            disabled={!!busy || error === 'bindingChanged' || error === 'workspaceChanged'} onClick={() => setConfirmDelete(true)}>
            {deleteTitle}
          </AntButton>
        )}
        <AntButton color="primary" onClick={onDone}>{t('finishBinding')}</AntButton>
      </div>
      {confirmDelete && (
        <AntDialog
          visible
          aria-label={deleteTitle}
          title={deleteTitle}
          content={<p>{t('workspaceDeleteNotice')}</p>}
          actions={[[
            { key: 'cancel', text: t('cancel'), className: 'health-dialog-cancel', onClick: () => setConfirmDelete(false) },
            { key: 'confirm', text: deleteTitle, danger: true, bold: true, onClick: () => update('delete') },
          ]]}
        />
      )}
    </>
  )
}
