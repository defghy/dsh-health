import type { ComponentType } from 'react'
import type { Translate } from './components/Controls'
import type { SessionService, WorkspaceService } from './sessions'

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
      component: ComponentType<{ size?: number }>
    ): () => void
  }
}
