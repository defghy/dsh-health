import React, { useEffect, useState } from 'react'
import { useApp } from '@client/global'
import { useModal } from '@client/hooks/useModal'
import type { SessionReference } from '@client/types'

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

// 只在弹窗显示期间订阅会话，不改变 DSH 主窗口选中的会话。
function SessionBody({ sessionId }: { sessionId: string }) {
  const { ctx, t, SessionProvider, renderSlot } = useApp()
  const [session, setSession] = useState<SessionReference | null>()

  useEffect(() => {
    try {
      const reference = ctx.sessions.retain(sessionId, { source: 'health', facets: { conversation: true } })
      setSession(reference)
      return () => reference.release()
    } catch {
      setSession(null)
    }
  }, [ctx, sessionId])

  if (session === null) return <p role="alert">{t('无法打开此会话。请确认会话仍可用。')}</p>
  if (!session) return <AntDotLoading />
  return <SessionProvider session={session}>{renderSlot('health.conversation', {})}</SessionProvider>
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
