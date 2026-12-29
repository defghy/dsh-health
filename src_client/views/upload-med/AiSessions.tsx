import React from 'react'
import { SessionBody } from './ParseConversation'
import { useApp } from '@client/global'
import type { MedicalBatchState, MedicalStatusResult } from '@host/types'
import { activateKeyboardAction } from '@client/components/Controls'
import { useModal } from '@client/hooks/useModal'

type Batch = Extract<MedicalStatusResult, { ok: true }>['batches'][number]

const batchLabels: Record<MedicalBatchState, string> = {
  starting: '正在启动',
  running: '运行中',
  completed: '已结束',
  interrupted: '异常结束',
}

function SessionPopup({ sessionId, close }: { sessionId: string; close: () => void }) {
  const { t } = useApp()
  return (
    <div className="health-session-popup" role="dialog" aria-labelledby="health-session-title">
      <header className="health-header">
        <AntButton className="health-back" fill="none" aria-label={t('返回')} onClick={close}>
          <span aria-hidden="true">‹</span>
        </AntButton>
        <h1 id="health-session-title">{t('医疗报告解析')}</h1>
      </header>
      <div className="health-session-body">
        <SessionBody sessionId={sessionId} />
      </div>
    </div>
  )
}

// 展示最近三次解析，打开后由弹窗独立订阅会话。
export function AiSessions({ batches = [] }: { batches?: Batch[] }) {
  const { t } = useApp()
  const { popup } = useModal()
  const recent = batches.slice(-3).reverse()

  const latest = recent[0]
  const active = recent.find(batch => batch.state === 'starting' || batch.state === 'running')
  const title = t(`会话`)

  function openSession(sessionId: string, trigger: HTMLElement) {
    popup({
      mask: false,
      content: SessionPopup,
      props: { sessionId },
      afterClose: () => trigger.focus({ preventScroll: true }),
    })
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
        <div className="health-sessions" onKeyDown={activateKeyboardAction}>
          <strong className="health-actions">
            {active && (
              <span className="health-session-progress" aria-hidden="true">
                {t(batchLabels[active.state])}<AntDotLoading className="health-loading-indicator" color="primary" />
              </span>
            )}
          </strong>
          <AntList className="health-inset-list">
            {recent.map(batch => (
              <AntList.Item key={batch.id} className="health-keyboard-action" disabled={batch.state === 'starting'}
                tabIndex={batch.state === 'starting' ? -1 : 0} aria-haspopup="dialog"
                extra={t(batchLabels[batch.state])} onClick={event => openSession(batch.sessionId, event.currentTarget)}>
                {fileCount(batch)}
              </AntList.Item>
            ))}
          </AntList>
        </div>
      )}
      <style>{styles}</style>
    </>
  )
}

const styles = `
.health-panel {
  .health-session-popup {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    height: 100%;
    padding-top: var(--dsh-frame-top-clearance, 0px);
  }
  .health-session-body {
    display: flex;
    flex: 1;
    min-height: 0;
    min-width: 0;
  }
  .health-sessions {
    border-top: 1px solid var(--adm-color-border);
    padding-top: 12px;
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
