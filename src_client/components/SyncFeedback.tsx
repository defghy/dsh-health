import React, { useEffect, useRef, useState } from 'react'
import { throttle } from 'es-toolkit'
import { loadPatients } from '@client/store/patients'
import { errorMessages } from '@client/messages'
import type { SyncStatus } from '@host/types'
import { appEl, useApp } from '@client/global'
import { reqCheckPull, reqPull, reqRetrySync, reqSyncStatus } from '@client/api'
import { RequestError } from './Controls'

export function SyncFeedback() {
  const { t } = useApp()
  const [status, setStatus] = useState<SyncStatus>()
  const [error, setError] = useState<string>()
  const [pulling, setPulling] = useState(false)
  const [pullError, setPullError] = useState<string>()
  const pullNow = useRef<() => void>(() => {})
  const [retrying, setRetrying] = useState(false)
  // Bumped when a fresh answer must win over a poll that is already in flight.
  const freshness = useRef(0)
  const pollNow = useRef<() => void>(() => {})

  useEffect(() => {
    let active = true
    // 请求结束后再预约下一次执行，避免慢请求重叠。
    const refresh = throttle(async () => {
      const stamp = freshness.current
      try {
        const result = await reqSyncStatus()
        if (!active || stamp !== freshness.current) return
        if (result.ok === false) setError(result.error === 'bindingChanged' ? undefined : result.error)
        else {
          setError(undefined)
          setStatus(result.status)
        }
      } catch {
        if (active && stamp === freshness.current) setError('syncReadFailed')
      } finally {
        if (active) refresh()
      }
    }, 2000)

    const pull = throttle(async () => {
      try {
        const check = await reqCheckPull()
        if (!active) return
        if (check.ok === false) {
          setPullError(check.error === 'bindingChanged' ? undefined : check.error)
          return
        }
        setPullError(undefined)
        if (!check.needsPull) return

        setPulling(true)
        const result = await reqPull()
        if (!active) return
        if (result.ok === false) setPullError(result.error === 'bindingChanged' ? undefined : result.error)
        else if (result.updated) void loadPatients()
      } catch {
        if (active) setPullError('repoDownloadFailed')
      } finally {
        if (active) {
          setPulling(false)
          pull()
        }
      }
    }, 60_000)

    pollNow.current = refresh.flush
    pullNow.current = pull.flush
    refresh()
    pull()
    return () => {
      active = false
      refresh.cancel()
      pull.cancel()
    }
  }, [])

  async function retry() {
    setRetrying(true)
    try {
      const result = await reqRetrySync()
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

  if (!pulling && !error && !pullError && (!status || status.state === 'idle')) return null

  const failure = pulling ? undefined : error ?? (status?.state === 'failed' ? status.error : pullError)
  const label = t(pulling ? '正在拉取远程数据'
    : failure ? errorMessages[failure]
    : status?.state === 'running' ? '正在同步到 GitHub…' : '本地变更等待同步到 GitHub')
  const retryAction = error ? pollNow.current
    : status?.state === 'failed' ? (retrying ? undefined : retry)
    : pullNow.current

  return (
    <>
      <AntFloatingBubble className="health-sync-bubble">
        <AntPopover
          trigger="click"
          placement="top-end"
          getContainer={() => appEl}
          content={failure ? <RequestError message={failure} retry={retryAction} /> : <span role="status">{label}</span>}
        >
          <AntButton fill="none" block className="health-sync-trigger" aria-label={label} aria-busy={pulling || status?.state === 'running'}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M20 7v5h-5M4 17v-5h5" />
              <path d="M5 8a8 8 0 0 1 13-2l2 2M4 16l2 2a8 8 0 0 0 13-2" />
            </svg>
          </AntButton>
        </AntPopover>
      </AntFloatingBubble>
      <style>{styles}</style>
    </>
  )
}

const styles = `
.health-panel {
  .health-sync-bubble {
    --initial-position-right: 16px;
    --initial-position-bottom: calc(72px + env(safe-area-inset-bottom));

    .adm-floating-bubble-boundary-outer {
      position: absolute;
      width: 100%;
      height: 100%;
    }

    .adm-floating-bubble-button { position: absolute; }
  }

  .health-sync-trigger {
    --text-color: inherit;
    display: grid;
    place-items: center;
    height: 100%;
    padding: 0;
    border-radius: inherit;

    svg { display: block; }
    &[aria-busy="true"] svg { animation: health-sync-spin 1s linear infinite; }
  }

  .health-sync-trigger:focus-visible { outline-offset: -3px; }
}

@keyframes health-sync-spin { to { transform: rotate(360deg); } }
`
