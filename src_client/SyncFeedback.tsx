import React, { useEffect, useState } from 'react'
import type { SyncStatus } from '../src_host/types'
import { reqSync } from './api'
import { RequestError } from './components/Controls'
import type { Translate } from './components/Controls'

export function SyncFeedback({ bindingId, t }: { bindingId: string; t: Translate }) {
  const [status, setStatus] = useState<SyncStatus>()
  const [error, setError] = useState<string>()
  const [attempt, setAttempt] = useState(0)
  const [retrying, setRetrying] = useState(false)

  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      try {
        const result = await reqSync('status', bindingId)
        if (!active) return
        if (result.ok === false) setError(result.error === 'bindingChanged' ? undefined : result.error)
        else {
          setError(undefined)
          setStatus(result.status)
        }
      } catch {
        if (active) setError('syncReadFailed')
      } finally {
        if (active) timer = setTimeout(refresh, 2000)
      }
    }
    void refresh()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [bindingId, attempt])

  async function retry() {
    setRetrying(true)
    try {
      const result = await reqSync('retry', bindingId)
      if (result.ok === false) setError(result.error)
      else {
        setError(undefined)
        setStatus(result.status)
      }
    } catch {
      setError('syncReadFailed')
    } finally {
      setRetrying(false)
      setAttempt(value => value + 1)
    }
  }

  if (error) return <RequestError message={error} retry={() => setAttempt(value => value + 1)} t={t} />
  if (!status || status.state === 'idle') return null
  if (status.state === 'failed') {
    return <RequestError message={status.error} retry={retrying ? undefined : retry} t={t} />
  }
  return <p className="health-muted" role="status">{t(status.state === 'running' ? 'syncRunning' : 'syncPending')}</p>
}
