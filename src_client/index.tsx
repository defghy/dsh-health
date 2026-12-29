import React from 'react'
import { createRoot } from 'react-dom/client'
import { unstableSetRender } from 'antd-mobile'
import type { ClientContext } from './types'
import { AppContext } from './global'
import { HealthPanel } from './HealthPanel'
import { dictionaries } from './messages'

if (import.meta.env.MODE === 'dev') {
  import('eruda').then(({ default: eruda }) => eruda.init())
}

// React 19 下为 antd-mobile 的 Modal 和 Toast 提供独立渲染入口。
unstableSetRender((node, container) => {
  const root = createRoot(container)
  root.render(node)
  return async () => {
    await new Promise(resolve => setTimeout(resolve, 0))
    root.unmount()
  }
})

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

export const inject = ['slots', 'locale', 'sessions']

export function apply(ctx: ClientContext) {
  ctx.effect(() => ctx.locale.register(locale, dictionaries), 'health: dictionaries')
  const t = ctx.locale.bind(locale)
  ctx.slots.inject('health.conversation', () =>
    ctx.slots.register({ name: 'health.conversation' }, ({ renderFactorySlot }) =>
      renderFactorySlot('conversation.content', {
        variant: 'embedded', phase: 'active', hero: false, onWorkspaceSelected: async () => {},
      }, {
        slots: {
          views: ({ renderSlot }) => renderSlot('conversation.session', { view: 'chat' }),
        },
      })
    )
  )

  ctx.slots.inject('main', () =>
    ctx.slots.register(
      {
        name: 'main',
        key: panelId,
        children: { 'health.conversation': { kind: 'single', scope: 'session' } },
        locale,
      },
      ({ t, SessionProvider, renderSlot }) => (
        <AppContext value={{ ctx, t, SessionProvider, renderSlot }}>
          <HealthPanel />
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
