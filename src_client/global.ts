import { createContext, useContext } from 'react'
import type { Translate } from './components/Controls'
import type { ClientContext } from './index'
import type { SessionNavigation } from './views/upload-med/AiSessions'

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
