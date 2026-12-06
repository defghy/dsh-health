import React, { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'

export type Translate = (key: string) => string

export function RequestError({ message, retry, t }: { message: string; retry?: () => void; t: Translate }) {
  return (
    <div className="health-feedback" role="alert">
      <span>{t(message)}</span>
      {retry && <button type="button" onClick={retry}>{t('retry')}</button>}
    </div>
  )
}

export function Progress({ label }: { label: string }) {
  return (
    <div className="health-progress" role="status">
      <span>{label}</span>
      <progress aria-label={label} />
    </div>
  )
}

export function ConfirmAction({ title, children, confirm, onCancel, onConfirm, danger = true, t }: {
  title: string
  children: ReactNode
  confirm: string
  onCancel: () => void
  onConfirm: () => void
  danger?: boolean
  t: Translate
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const label = useId()
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    dialog.showModal()
    dialog.querySelector('button')?.focus()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={label}
      aria-describedby={`${label}-description`}
      onCancel={event => {
        event.preventDefault()
        onCancel()
      }}
    >
      <h2 id={label}>{title}</h2>
      <p id={`${label}-description`}>{children}</p>
      <div className="health-actions">
        <button type="button" onClick={onCancel}>{t('cancel')}</button>
        <button type="button" className={danger ? 'health-danger' : 'health-primary'} onClick={onConfirm}>{confirm}</button>
      </div>
    </dialog>
  )
}
