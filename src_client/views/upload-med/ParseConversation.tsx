import React, { useEffect, useState } from 'react'
import { useApp } from '@client/global'
import type { ChatViewProps, ConversationProps, SessionReference } from '@client/types'

function ChatView({ renderSlot }: ChatViewProps) {
  return renderSlot('conversation.session', { view: 'chat' })
}

export function ParseConversation({ renderFactorySlot }: ConversationProps) {
  return renderFactorySlot('conversation.content', {
    variant: 'embedded', phase: 'active', hero: false, onWorkspaceSelected: async () => {},
  }, { slots: { views: ChatView } })
}

// 只在弹窗显示期间订阅解析会话，不改变 DSH 主窗口选中的会话。
export function SessionBody({ sessionId }: { sessionId: string }) {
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
