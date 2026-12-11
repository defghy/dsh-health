import React, { useState } from 'react'
import type { MedicalBatchState, MedicalStatusResult } from '../../../src_host/types'
import type { Translate } from '../../components/Controls'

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
  const [selected, setSelected] = useState<string>()
  const [openFailed, setOpenFailed] = useState(false)
  const recent = batches.slice(-3).reverse()

  const latest = recent[0]
  const title = t('medicalAiSessions')
  const confirmTitle = t('medicalOpenSessionConfirm')

  function close() {
    setSelected(undefined)
    setOpenFailed(false)
  }

  function confirmOpen() {
    if (!selected || !has(selected)) {
      setOpenFailed(true)
      return
    }
    try {
      open(selected)
      close()
    } catch {
      setOpenFailed(true)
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
        <AntCard className="health-card health-ai-sessions" bodyClassName="health-stack">
          <h2>{title}</h2>
          <ul className="health-list">
            {recent.map(batch => (
              <li key={batch.id}>
                <AntButton className="health-session-action" fill="none" block aria-haspopup="dialog"
                  onClick={() => setSelected(batch.sessionId)}>
                  <span className="health-session-summary">
                    <span>{fileCount(batch)}</span>
                    <span className="health-upload-state">
                      {t(batchLabels[batch.state])} <span aria-hidden="true">›</span>
                    </span>
                  </span>
                </AntButton>
              </li>
            ))}
          </ul>
        </AntCard>
      )}
      {selected && (
        <AntDialog
          visible
          aria-label={confirmTitle}
          title={confirmTitle}
          content={<>
            <p>{t('medicalOpenSessionHelp')}</p>
            {openFailed && <p role="alert">{t('medicalOpenSessionFailed')}</p>}
          </>}
          actions={[[
            { key: 'cancel', text: t('cancel'), className: 'health-dialog-cancel', onClick: close },
            { key: 'confirm', text: t('medicalOpenSession'), bold: true, onClick: confirmOpen },
          ]]}
        />
      )}
      <style>{styles}</style>
    </>
  )
}

const styles = `
.health-panel {
  .health-visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    clip-path: inset(50%);
    overflow: hidden;
  }
}

.health-ai-sessions .health-list > li + li {
  border-top: 1px solid var(--adm-color-border);
}

.health-ai-sessions .health-session-action {
  min-height: 44px;
  padding: 10px 0;
  font-size: inherit;
  text-align: start;
}

.health-ai-sessions .health-session-summary {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}
`
