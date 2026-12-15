import React, { useEffect, useState } from 'react'
import type { WorkspaceRegistration, WorkspaceResult } from '@host/types'
import { reqCreateWorkspace, reqDeleteWorkspace, reqWorkspaceStatus } from '@client/api'
import { Progress, RequestError } from '@client/components/Controls'
import { useModal } from '@client/hooks/useModal'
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
      const result = await confirm({ title: deleteTitle, content: t(`将移除 DSH 工作区登记。仓库、本地资料和 DSH 会话历史会保留。`), danger: true })
      if (result === 'cancel') return
    }
    setError(undefined)
    setBusy(action === 'create' ? '正在登记工作区…' : '正在删除工作区登记…')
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
  const deleteTitle = t(`删除工作区`)

  return (
    <>
      {workspace && <p>{t(`已登记工作区`)} · <strong>{workspace.title}</strong></p>}
      {workspace === null && <p className="health-muted">{t(`登记后可在 DSH 工作区内使用健康管理技能。`)}</p>}
      {busy && <Progress label={t(busy)} />}
      {workspace === undefined && !error && <Progress label={t(`正在读取工作区登记…`)} />}
      {error && <RequestError message={error} t={t} retry={retry} />}
      <div className="health-actions">
        {workspace === null && (
          <AntButton disabled={!!busy || error === 'bindingChanged'} onClick={() => update('create')}>
            {t(`新建工作区`)}
          </AntButton>
        )}
        {workspace?.canDelete && (
          <AntButton color="danger" fill="outline"
            disabled={!!busy || error === 'bindingChanged' || error === 'workspaceChanged'}
            onClick={() => update('delete')}>
            {deleteTitle}
          </AntButton>
        )}
        <AntButton color="primary" onClick={onDone}>{t(`完成`)}</AntButton>
      </div>
    </>
  )
}
