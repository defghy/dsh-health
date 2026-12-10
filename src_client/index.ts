import { createElement as h } from 'react'
import type { ComponentType } from 'react'
import type { Translate } from './components/Controls'
import { HealthPanel } from './HealthPanel'
import { dictionaries } from './messages'
import type { SessionNavigation } from './views/upload-med/AiSessions'

interface ClientContext {
  effect(setup: () => () => void, label: string): () => void
  sessions: { list: SessionNavigation['list'] }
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
  return h(
    'svg',
    {
      viewBox: '0 0 24 24',
      width: size,
      height: size,
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.75,
      strokeLinejoin: 'round',
      'aria-hidden': true,
    },
    h('path', { d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z' })
  )
}

export const inject = ['slots', 'locale', 'sessions', 'uiWorkspace']

export function apply(ctx: ClientContext) {
  ctx.effect(() => ctx.locale.register(locale, dictionaries), 'health: dictionaries')
  const t = ctx.locale.bind(locale)
  const sessionNavigation: SessionNavigation = {
    list: ctx.sessions.list,
    open: sessionId => ctx.uiWorkspace.openSession(sessionId),
  }

  ctx.slots.inject('main', () =>
    ctx.slots.register(
      {
        name: 'main',
        key: panelId,
        locale,
      },
      props => h(HealthPanel, { ...props, sessionNavigation })
    )
  )

  ctx.slots.inject('sidebar.panellist', () =>
    ctx.slots.register(
      {
        name: 'sidebar.panellist',
        id: panelId,
        label: () => t('panel'),
        locale,
      },
      HealthIcon
    )
  )
}
