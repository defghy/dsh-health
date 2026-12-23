import { useEffect, useEffectEvent } from 'react'
import type { PushEvents } from '@host/types'

const events = new EventTarget()
const latest = new Map<keyof PushEvents, unknown>()

// 共用一个 SSE 连接，按消息中的事件名分发数据。
export function useConnectPush() {
  useEffect(() => {
    const source = new EventSource('api/dsh-health/client/push')
    source.addEventListener('message', message => {
      const { event, data } = JSON.parse(message.data)
      latest.set(event, data)
      events.dispatchEvent(new CustomEvent(event, { detail: data }))
    })
    return () => {
      source.close()
      latest.clear()
    }
  }, [])
}

// 订阅时回放最新数据。
export function usePush<K extends keyof PushEvents>(
  event: K, listener: (data: PushEvents[K]) => void,
) {
  const callback = useEffectEvent(listener)

  useEffect(() => {
    const handle = (message: Event) => callback((message as CustomEvent<PushEvents[K]>).detail)
    events.addEventListener(event, handle)
    if (latest.has(event)) callback(latest.get(event) as PushEvents[K])
    return () => events.removeEventListener(event, handle)
  }, [event])
}
