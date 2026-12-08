import React, { useId, useLayoutEffect, useRef } from 'react'
import type { ComponentPropsWithoutRef, KeyboardEvent, ReactNode } from 'react'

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
    <div className="health-progress" role="status">
      <span>{label}</span>
      <AntDotLoading color="primary" aria-hidden="true" />
    </div>
  )
}

type RequiredInputProps = ComponentPropsWithoutRef<typeof AntInput> & {
  describedBy?: string
  invalid?: boolean
  spellCheck?: boolean
}

export function RequiredInput({ describedBy, invalid = false, spellCheck, ...props }: RequiredInputProps) {
  return (
    <AntInput
      {...props}
      className="health-input"
      ref={field => {
        const input = field?.nativeElement
        if (!input) return
        // AntInput does not forward these attributes to its native input.
        input.required = true
        input.setAttribute('aria-invalid', String(invalid))
        if (describedBy) input.setAttribute('aria-describedby', describedBy)
        else input.removeAttribute('aria-describedby')
        if (spellCheck !== undefined) input.spellcheck = spellCheck
      }}
    />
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
  const content = useRef<HTMLParagraphElement>(null)
  const description = useId()
  useLayoutEffect(() => {
    const trigger = document.activeElement
    const dialog = content.current?.closest('[role="dialog"]')
    dialog?.setAttribute('aria-modal', 'true')
    dialog?.setAttribute('aria-describedby', description)
    dialog?.querySelector('button')?.focus()
    return () => {
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus()
    }
  }, [description])

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onCancel()
    }
    if (event.key !== 'Tab') return
    const actions = content.current?.closest('[role="dialog"]')?.querySelectorAll('button')
    if (!actions?.length) return
    const first = actions[0]
    const last = actions[actions.length - 1]
    if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
      event.preventDefault()
      if (event.shiftKey) last.focus()
      else first.focus()
    }
  }
  return (
    <div className="health-dialog" onKeyDown={handleKeyDown}>
      <AntDialog
        visible
        aria-label={title}
        title={title}
        content={<p id={description} ref={content}>{children}</p>}
        actions={[[
          { key: 'cancel', text: t('cancel'), className: 'health-dialog-cancel', onClick: onCancel },
          { key: 'confirm', text: confirm, danger, bold: true, onClick: onConfirm },
        ]]}
      />
    </div>
  )
}
