import React, { useState } from 'react'
import type { MedicalBatchState, MedicalStatusResult } from '@host/types'
import { activateKeyboardAction } from '@client/components/Controls'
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
        <div onKeyDown={activateKeyboardAction}>
          <AntCard className="health-card" bodyClassName="health-stack">
            <h2>{title}</h2>
            <AntList className="health-inset-list">
              {recent.map(batch => (
                <AntList.Item key={batch.id} className="health-keyboard-action" tabIndex={0} aria-haspopup="dialog"
                  extra={t(batchLabels[batch.state])} onClick={() => setSelected(batch.sessionId)}>
                  {fileCount(batch)}
                </AntList.Item>
              ))}
            </AntList>
          </AntCard>
        </div>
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
`
