import React, { useEffect, useRef, useState } from 'react'
import { throttle } from 'es-toolkit'
import { loadPatients } from '@client/store/patients'
import { errorMessages } from '@client/messages'
import { usePush } from '@client/api-push'
import { SYNC_STATUS_EVENT, type PushSyncStatus } from '@host/types'
import { appEl, useApp } from '@client/global'
import { reqCheckPull, reqPull, reqRetrySync } from '@client/api'
import { RequestError } from './Controls'

export function SyncFeedback() {
  const { t } = useApp()
  const [sync, setSync] = useState<PushSyncStatus>({ status: 'idle' })
  const [error, setError] = useState<string>()
  const [pulling, setPulling] = useState(false)
  const [pullError, setPullError] = useState<string>()
  const pullNow = useRef<() => void>(() => {})
  const [retrying, setRetrying] = useState(false)

  usePush(SYNC_STATUS_EVENT, next => {
    setError(undefined)
    setSync(next)
  })

  useEffect(() => {
    let active = true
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

    pullNow.current = pull.flush
    pull()
    return () => {
      active = false
      pull.cancel()
    }
  }, [])

  async function retry() {
    setRetrying(true)
    setError(undefined)
    try {
      const result = await reqRetrySync()
      if (result.ok === false) setError(result.error)
    } catch {
      setError('syncRetryFailed')
    } finally {
      setRetrying(false)
    }
  }

  if (!pulling && !error && !pullError && sync.status === 'idle') return null

  const syncing = sync.status === 'commit' || sync.status === 'push'
  const failure = pulling ? undefined : error ?? (sync.status === 'error' ? sync.error : pullError)
  const label = t(pulling ? '正在拉取远程数据'
    : failure ? errorMessages[failure]
    : sync.status === 'commit' ? '正在提交本地变更…' : '正在推送到 GitHub…')
  const retryAction = error || sync.status === 'error' ? (retrying ? undefined : retry) : pullNow.current

  return (
    <>
      <AntFloatingBubble className="health-sync-bubble">
        <AntPopover
          trigger="click"
          placement="top-end"
          getContainer={() => appEl}
          content={failure ? <RequestError message={failure} retry={retryAction} /> : <span role="status">{label}</span>}
        >
          <AntButton fill="none" block className="health-sync-trigger" aria-label={label} aria-busy={pulling || syncing}>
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
