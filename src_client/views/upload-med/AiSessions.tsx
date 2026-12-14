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
  starting: 'medicalBatchStarting',
  running: 'medicalBatchRunning',
  completed: 'medicalBatchCompleted',
  interrupted: 'medicalBatchInterrupted',
}

export function AiSessions({ batches = [], navigation, t }: {
  batches?: Batch[]; navigation: SessionNavigation; t: Translate
}) {
  const { has, open } = navigation
  const { confirm } = useModal(t)
  const recent = batches.slice(-3).reverse()

  const latest = recent[0]
  const active = recent.find(batch => batch.state === 'starting' || batch.state === 'running')
  const title = t('medicalAiSessions')

  async function confirmOpen(sessionId: string) {
    let content = t('medicalOpenSessionHelp')
    while (true) {
      const result = await confirm({
        title: t('medicalOpenSessionConfirm'),
        content,
        confirmText: t('medicalOpenSession'),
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
      content = t('medicalOpenSessionFailed')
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
