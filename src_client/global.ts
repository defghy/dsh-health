import { createContext, useContext } from 'react'
import type { ClientContext } from './types'
import type { Translate } from './components/Controls'

export type SessionNavigation = {
  /** Whether the Session is still part of the Client catalog. */
  has: (sessionId: string) => boolean
  open: (sessionId: string) => void
}

export interface AppContextValue {
  ctx: ClientContext
  t: Translate
  sessionNavigation: SessionNavigation
}

export const AppContext = createContext<AppContextValue | null>(null)

export function useApp() {
  return useContext(AppContext)!
}

// 健康面板为单实例，React 在根节点卸载时传入 null。
export let appEl: HTMLElement | null = null

export function setAppEl(node: HTMLElement | null) {
  appEl = node
}
