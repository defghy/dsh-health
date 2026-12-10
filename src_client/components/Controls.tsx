import React from 'react'
import progressCss from './Progress.css?inline'

export type Translate = (key: string) => string

export function RequestError({ message, retry, t }: { message: string; retry?: () => void; t: Translate }) {
  return (
    <div className="health-feedback" role="alert">
      <span>{t(message)}</span>
      {retry && <AntButton size="small" color="primary" fill="outline" onClick={retry}>{t('retry')}</AntButton>}
    </div>
  )
}

export function Progress({ label }: { label: string }) {
  return (
    <div role="status">
      <AntProgressCircle className="health-progress" percent={25}>{label}</AntProgressCircle>
      <style>{progressCss}</style>
    </div>
  )
}
