import React from 'react'
import type { MedicalBatchState, MedicalStatusResult } from '@host/types'
import { activateKeyboardAction } from '@client/components/Controls'
import { useModal } from '@client/hooks/useModal'
import type { Translate } from '@client/components/Controls'

type Batch = Extract<MedicalStatusResult, { ok: true }>['batches'][number]

export type SessionNavigation = {
  /** Whether the Session is still part of the Client catalog. */
  has: (sessionId: string) => boolean
  open: (sessionId: string) => void
}

const batchLabels: Record<MedicalBatchState, string> = {
  starting: '正在启动',
  running: '运行中',
  completed: '已结束',
  interrupted: '异常结束',
}

export function AiSessions({ batches = [], navigation, t }: {
  batches?: Batch[]; navigation: SessionNavigation; t: Translate
}) {
  const { has, open } = navigation
  const { confirm } = useModal(t)
  const recent = batches.slice(-3).reverse()

  const latest = recent[0]
  const active = recent.find(batch => batch.state === 'starting' || batch.state === 'running')
  const title = t(`医疗报告解析-会话`)

  async function confirmOpen(sessionId: string) {
    let content = t(`进行中的解析会在后台继续。`)
    while (true) {
      const result = await confirm({
        title: t(`在 DSH 中打开此会话？`),
        content,
        confirmText: t(`打开会话`),
      })
      if (result === 'cancel') return
      if (has(sessionId)) {
        try {
          open(sessionId)
          return
        } catch {
          // 会话打开失败时允许重试。
        }
      }
      content = t(`无法打开此会话。请确认会话仍可用。`)
    }
  }

  function fileCount(batch: Batch) {
    return `${batch.count} ${t(batch.count === 1 ? 'medicalSingleFile' : 'medicalMultipleFiles')}`
  }

  return (
    <>
      <div className="health-visually-hidden" role="status">
        {latest && `${title} · ${t(batchLabels[latest.state])} · ${fileCount(latest)}`}
      </div>
      {latest && (
        <div onKeyDown={activateKeyboardAction}>
          <AntCard className="health-card" bodyClassName="health-stack">
            <h2 className="health-sessions-title">
              {title}
              {active && (
                <span className="health-session-progress" aria-hidden="true">
                  {t(batchLabels[active.state])}<AntDotLoading className="health-loading-indicator" color="primary" />
                </span>
              )}
            </h2>
            <AntList className="health-inset-list">
              {recent.map(batch => (
                <AntList.Item key={batch.id} className="health-keyboard-action" tabIndex={0} aria-haspopup="dialog"
                  extra={t(batchLabels[batch.state])} onClick={() => confirmOpen(batch.sessionId)}>
                  {fileCount(batch)}
                </AntList.Item>
              ))}
            </AntList>
          </AntCard>
        </div>
      )}
      <style>{styles}</style>
    </>
  )
}

const styles = `
.health-panel {
  .health-sessions-title {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }
  .health-session-progress {
    color: var(--adm-color-primary);
    font-size: 0.9rem;
    white-space: nowrap;
  }
  .health-visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    clip-path: inset(50%);
    overflow: hidden;
  }
}
`
