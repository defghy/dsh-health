import React, { useEffect, useRef, useState } from 'react'
import { useApp } from '@client/global'
import { useNavigate } from 'react-router'
import { Progress, RequestError } from '@client/components/Controls'
import { bindingErrorMessage, useGithub } from '@client/store/github'

/** 启动检查页，读取 GitHub 绑定状态并跳转到报告页或对应的绑定步骤。 */
export function Startup({ enteringPanel, refresh }: { enteringPanel: boolean; refresh: boolean }) {
  const { t } = useApp()
  const navigate = useNavigate()
  const initialize = useGithub(state => state.initialize)
  const readBinding = useGithub(state => state.readBinding)
  const [error, setError] = useState<string>()
  const cachedBinding = useGithub(state => enteringPanel || refresh ? undefined : state.binding)
  // Only the first launch may reuse the cached snapshot or initialize the Host;
  // a retry always reads the binding back.
  const started = useRef(false)

  useEffect(() => { void start() }, [])

  async function start() {
    const first = !started.current
    started.current = true
    setError(undefined)
    try {
      const result = first && cachedBinding ? Promise.resolve(cachedBinding)
        : first && enteringPanel ? initialize() : readBinding()
      const binding = await result
      if (binding.repository) navigate('/records', { replace: true })
      else navigate('/github-binding', { replace: true, state: { step: binding.user ? 2 : 1 } })
    } catch (failure) {
      setError(bindingErrorMessage(failure))
    }
  }

  return (
    <div className="health-main">
      {error ? <RequestError message={error} retry={() => void start()} /> : <Progress label={t(`正在检查 GitHub 授权和仓库…`)} />}
    </div>
  )
}
