import { useEffect, useEffectEvent } from 'react'
import { SYNC_STATUS_EVENT, type PushEvents } from '@host/types'

const events = new EventTarget()
const latest: Partial<PushEvents> = {}

function publish<K extends keyof PushEvents>(event: K, data: PushEvents[K]) {
  latest[event] = data
  events.dispatchEvent(new CustomEvent(event, { detail: data }))
}

export function useConnectPush() {
  useEffect(() => {
    const source = new EventSource('api/dsh-health/client/push')
    source.addEventListener(SYNC_STATUS_EVENT, event => publish(SYNC_STATUS_EVENT, JSON.parse(event.data)))
    source.onerror = () => {
      const status = latest[SYNC_STATUS_EVENT]?.status
      if (status === 'commit' || status === 'pull' || status === 'push') publish(SYNC_STATUS_EVENT, { status: 'idle' })
    }
    return () => {
      source.close()
      delete latest[SYNC_STATUS_EVENT]
    }
  }, [])
}

export function usePush<K extends keyof PushEvents>(event: K, listener: (data: PushEvents[K]) => void) {
  const callback = useEffectEvent(listener)

  useEffect(() => {
    const handle = (message: Event) => callback((message as CustomEvent<PushEvents[K]>).detail)
    events.addEventListener(event, handle)
    if (latest[event]) callback(latest[event])
    return () => events.removeEventListener(event, handle)
  }, [event])
}
