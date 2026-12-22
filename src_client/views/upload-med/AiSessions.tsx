import React, { useState } from 'react'
import { createPortal } from 'react-dom'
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

type SessionPopup = { id: string; container: HTMLDivElement; close: () => void }

// 将内容从主 React 树投送到 popup，保留 DSH 的渲染上下文和批次状态更新。
function PopupContainer({ close, mount }: { close: () => void; mount: (el: HTMLDivElement, close: () => void) => void }) {
  return <div className="health-session-popup" role="dialog" aria-labelledby="health-session-title" ref={el => { if (el) mount(el, close) }} />
}

// 展示最近三次解析，弹窗按批次 ID 跟随后台状态刷新。
export function AiSessions({ batches = [] }: { batches?: Batch[] }) {
  const { t } = useApp()
  const { popup } = useModal()
  const [dialog, setDialog] = useState<SessionPopup>()
  const selected = dialog && batches.find(batch => batch.id === dialog.id)
  const recent = batches.slice(-3).reverse()

  const latest = recent[0]
  const active = recent.find(batch => batch.state === 'starting' || batch.state === 'running')
  const title = t(`医疗报告解析-会话`)

  function openSession(id: string, trigger: HTMLElement) {
    popup({
      mask: false,
      content: PopupContainer,
      props: { mount: (container, close) => setDialog({ id, container, close }) },
      afterClose: () => {
        setDialog(undefined)
        trigger.focus({ preventScroll: true })
      },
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
                  extra={t(batchLabels[batch.state])} onClick={event => openSession(batch.id, event.currentTarget)}>
                  {fileCount(batch)}
                </AntList.Item>
              ))}
            </AntList>
          </AntCard>
        </div>
      )}
      {selected && createPortal(<>
        <header className="health-header">
          <AntButton className="health-back" fill="none" aria-label={t('返回')} onClick={dialog.close}>
            <span aria-hidden="true">‹</span>
          </AntButton>
          <h1 id="health-session-title">{t('医疗报告解析')}</h1>
          <span role="status">{t(batchLabels[selected.state])}</span>
        </header>
        <div className="health-session-body">
          {selected.state === 'starting' ? <AntDotLoading /> : <SessionBody key={selected.sessionId} sessionId={selected.sessionId} />}
        </div>
      </>, dialog.container)}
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

    .health-header [role=status] { margin-left: auto; }
  }
  .health-session-body {
    display: flex;
    flex: 1;
    min-height: 0;
    min-width: 0;
  }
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
