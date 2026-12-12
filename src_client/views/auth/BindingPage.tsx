import React, { useEffect, useState } from 'react'
import { Navigate } from 'react-router'
import { Progress, RequestError } from '@client/components/Controls'
import type { Translate } from '@client/components/Controls'
import { bindingErrorMessage, useGithub } from '@client/store/github'
import { GithubBinding } from './GithubBinding'

/** GitHub 绑定页，从「我的」进入时先刷新绑定状态，再显示绑定流程。 */
export function BindingPage({ fromMe, initialStep, onDone, onBindingChanged, t }: {
  fromMe: boolean; initialStep: 1 | 2; onDone: () => void; onBindingChanged: () => void; t: Translate
}) {
  const hasBinding = useGithub(state => !!state.binding)
  const readBinding = useGithub(state => state.readBinding)
  const [checked, setChecked] = useState(!fromMe)
  const [error, setError] = useState<string>()

  useEffect(() => {
    if (fromMe) void load()
  }, [])

  async function load() {
    setError(undefined)
    try {
      await readBinding()
      setChecked(true)
    } catch (failure) {
      setError(bindingErrorMessage(failure))
    }
  }

  function renderContent() {
    if (error) {
      return <RequestError message={error} retry={() => void load()} t={t} />
    } else if (!checked) {
      return <Progress label={t('loading')} />
    } else {
      return <GithubBinding initialStep={initialStep} onDone={onDone} onBindingChanged={onBindingChanged} t={t} />
    }
  }

  if (!hasBinding && !fromMe) return <Navigate replace to="/" />
  return (
    <div className="health-main"><div className="health-width">
      {renderContent()}
    </div></div>
  )
}
