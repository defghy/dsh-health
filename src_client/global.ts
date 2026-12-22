import { createContext, useContext } from 'react'
import type { ClientContext, PanelProps } from './types'

export interface AppContextValue extends PanelProps {
  ctx: ClientContext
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
