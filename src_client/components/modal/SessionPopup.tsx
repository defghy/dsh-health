import React from 'react'
import { useApp } from '@client/global'
import { useModal } from '@client/hooks/useModal'
import { SessionBody } from '@client/views/upload-med/ParseConversation'

type SessionProps = { sessionId: string; title: string }

export function useSessionPopup() {
  const { popup } = useModal()

  return function popupSession(props: SessionProps, trigger: HTMLElement) {
    popup({
      mask: false,
      content: SessionPopup,
      props,
      afterClose: () => trigger.focus({ preventScroll: true }),
    })
  }
}

function SessionPopup({ sessionId, title, close }: SessionProps & { close: () => void }) {
  const { t } = useApp()
  return (
    <div className="health-session-popup" role="dialog" aria-labelledby="health-session-title">
      <header className="health-header">
        <AntButton className="health-back" fill="none" aria-label={t('返回')} onClick={close}>
          <span aria-hidden="true">‹</span>
        </AntButton>
        <h1 id="health-session-title">{title}</h1>
      </header>
      <div className="health-session-body">
        <SessionBody sessionId={sessionId} />
      </div>
      <style>{styles}</style>
    </div>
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
}
`
