import React, { useEffect, useRef, useState } from 'react'
import type { SyncStatus } from '../src_host/types'
import { reqSync } from './api'
import { RequestError } from './components/Controls'
import type { Translate } from './components/Controls'

export function SyncFeedback({ bindingId, t }: { bindingId: string; t: Translate }) {
  const [status, setStatus] = useState<SyncStatus>()
  const [error, setError] = useState<string>()
  const [retrying, setRetrying] = useState(false)
  // Bumped when a fresh answer must win over a poll that is already in flight.
  const freshness = useRef(0)
  const pollNow = useRef<() => void>(() => {})

  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      const stamp = freshness.current
      try {
        const result = await reqSync('status', bindingId)
        if (!active || stamp !== freshness.current) return
        if (result.ok === false) setError(result.error === 'bindingChanged' ? undefined : result.error)
        else {
          setError(undefined)
          setStatus(result.status)
        }
      } catch {
        if (active && stamp === freshness.current) setError('syncReadFailed')
      } finally {
        if (active) timer = setTimeout(refresh, 2000)
      }
    }
    pollNow.current = () => {
      clearTimeout(timer)
      void refresh()
    }
    void refresh()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [bindingId])

  async function retry() {
    setRetrying(true)
    try {
      const result = await reqSync('retry', bindingId)
      freshness.current += 1
      if (result.ok === false) setError(result.error)
      else {
        setError(undefined)
        setStatus(result.status)
      }
    } catch {
      setError('syncReadFailed')
    } finally {
      setRetrying(false)
    }
  }

  if (error) return <RequestError message={error} retry={pollNow.current} t={t} />
  if (!status || status.state === 'idle') return null
  if (status.state === 'failed') {
    return <RequestError message={status.error} retry={retrying ? undefined : retry} t={t} />
  }
  return <p className="health-muted" role="status">{t(status.state === 'running' ? 'syncRunning' : 'syncPending')}</p>
}
