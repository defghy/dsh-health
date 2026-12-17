import React from 'react'
import { createRoot } from 'react-dom/client'
import { unstableSetRender } from 'antd-mobile'
import type { ComponentType } from 'react'
import type { Translate } from './components/Controls'
import { AppContext } from './global'
import { HealthPanel } from './HealthPanel'
import { dictionaries } from './messages'
import { installParseSessionFilter } from './sessions'
import type { SessionNavigation } from './views/upload-med/AiSessions'
import type { SessionService, WorkspaceService } from './sessions'
import eruda from 'eruda'

eruda.init()
// React 19 下为 antd-mobile 的 Modal 和 Toast 提供独立渲染入口。
unstableSetRender((node, container) => {
  const root = createRoot(container)
  root.render(node)
  return async () => {
    await new Promise(resolve => setTimeout(resolve, 0))
    root.unmount()
  }
})

export interface ClientContext {
  effect(setup: () => () => void, label: string): () => void
  sessions: SessionService
  workspaces: WorkspaceService
  uiWorkspace: { openSession(sessionId: string): void }
  locale: {
    register(namespace: string, dictionaries: Record<string, Record<string, string>>): () => void
    bind(namespace: string): (key: string) => string
  }
  slots: {
    inject(name: 'main' | 'sidebar.panellist', setup: () => () => void): void
    register(options: { name: 'main'; key: string; locale: string }, component: ComponentType<{ t: Translate }>): () => void
    register(
      options: { name: 'sidebar.panellist'; id: string; label: () => string; locale: string },
      component: typeof HealthIcon
    ): () => void
  }
}

const panelId = 'dsh-health'
const locale = 'health'

function HealthIcon({ size = 16 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor"
      strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" aria-hidden={true}>
      <rect x="3" y="7" width="18" height="13" rx="3" />
      <path d="M8 7V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v1M12 11v5m-2.5-2.5h5" />
    </svg>
  )
}

export const inject = ['slots', 'locale', 'sessions', 'workspaces', 'uiWorkspace']

export function apply(ctx: ClientContext) {
  ctx.effect(() => ctx.locale.register(locale, dictionaries), 'health: dictionaries')
  const t = ctx.locale.bind(locale)
  const parseSessions = installParseSessionFilter(ctx.sessions, ctx.workspaces)
  ctx.effect(() => () => parseSessions.dispose(), 'health: parse session filter')
  const sessionNavigation: SessionNavigation = {
    has: sessionId => parseSessions.has(sessionId),
    open: (sessionId) => {
      parseSessions.reveal(sessionId)
      ctx.uiWorkspace.openSession(sessionId)
    },
  }

  ctx.slots.inject('main', () =>
    ctx.slots.register(
      {
        name: 'main',
        key: panelId,
        locale,
      },
      ({ t }) => (
        <AppContext value={{ ctx, t, sessionNavigation }}>
          <HealthPanel t={t} sessionNavigation={sessionNavigation} />
        </AppContext>
      )
    )
  )

  ctx.slots.inject('sidebar.panellist', () =>
    ctx.slots.register(
      {
        name: 'sidebar.panellist',
        id: panelId,
        label: () => t(`Health · 医疗报告`),
        locale,
      },
      HealthIcon
    )
  )
}
