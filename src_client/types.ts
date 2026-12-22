import type { ComponentType, ReactNode } from 'react'
import type { Translate } from './components/Controls'

export interface SessionReference {
  release(): void
}

export interface PanelProps {
  t: Translate
  SessionProvider: ComponentType<{ session: SessionReference; children: ReactNode }>
  renderSlot(name: 'health.conversation', props: {}): ReactNode
}

export interface ConversationProps {
  renderFactorySlot(
    name: 'conversation.content',
    props: { variant: 'embedded'; phase: 'active'; hero: false; onWorkspaceSelected: () => Promise<void> },
    options: { slots: { views: ComponentType<ChatViewProps> } },
  ): ReactNode
}

export interface ChatViewProps {
  renderSlot(name: 'conversation.session', props: { view: 'chat' }): ReactNode
}

export interface ClientContext {
  effect(setup: () => () => void, label: string): () => void
  sessions: {
    retain(id: string, options: { source: 'health'; facets: { conversation: true } }): SessionReference
  }
  locale: {
    register(namespace: string, dictionaries: Record<string, Record<string, string>>): () => void
    bind(namespace: string): (key: string) => string
  }
  slots: {
    inject(name: 'main' | 'sidebar.panellist' | 'health.conversation', setup: () => () => void): void
    register(options: {
      name: 'main'
      key: string
      locale: string
      children: { 'health.conversation': { kind: 'single'; scope: 'session' } }
    }, component: ComponentType<PanelProps>): () => void
    register(options: { name: 'health.conversation' }, component: ComponentType<ConversationProps>): () => void
    register(
      options: { name: 'sidebar.panellist'; id: string; label: () => string; locale: string },
      component: ComponentType<{ size?: number }>
    ): () => void
  }
}
