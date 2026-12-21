import React from 'react'
import { useApp } from '@client/global'
import { errorMessages } from '@client/messages'

export type Translate = (key: string) => string

// antd-mobile 的可点击列表项和标签项需要补充键盘激活。
export function activateKeyboardAction(event: React.KeyboardEvent<HTMLElement>) {
  if (event.key !== 'Enter' && event.key !== ' ') return
  const item = event.target
  if (!(item instanceof HTMLElement) || !item.classList.contains('health-keyboard-action')) return
  event.preventDefault()
  if (!event.repeat) item.click()
}

export function RequestError({ message, detail, retry }: { message: string; detail?: string; retry?: () => void }) {
  const { t } = useApp()
  return (
    <div className="health-feedback" role="alert">
      <span>{t(errorMessages[message])}</span>
      {detail && <pre>{detail}</pre>}
      {retry && <AntButton size="small" color="primary" fill="outline" onClick={retry}>{t(`重试`)}</AntButton>}
    </div>
  )
}

export function Progress({ label }: { label: string }) {
  return (
    <div className="health-loading" role="status">
      {label} <AntDotLoading className="health-loading-indicator" aria-hidden="true" />
    </div>
  )
}
