import React, { useEffect, useId, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { Patient, PatientRequest, PatientResult } from '../src_host/types'
import { reqPatients } from './api'
import { ConfirmAction, RequestError } from './components/Controls'
import type { Translate } from './components/Controls'

type PatientData = Extract<PatientResult, { ok: true }>
type PatientFailure = { message: string; retry?: () => void }

export function usePatients(bindingId: string, enabled: boolean, onBindingChanged: () => void) {
  const [data, setData] = useState<PatientData>()
  const [failure, setFailure] = useState<PatientFailure>()
  const [loading, setLoading] = useState(false)
  const [writing, setWriting] = useState(false)
  const version = useRef(0)

  useEffect(() => {
    if (!enabled) return
    void load()
    // Leaving 我的 invalidates any list request still in flight.
    return () => { version.current += 1 }
  }, [bindingId, enabled, onBindingChanged])

  async function load() {
    const request = ++version.current
    const current = () => version.current === request
    // Keep the latest state visible when moving between 我的 and 患者管理.
    setLoading(true)
    setFailure(undefined)
    try {
      const result = await reqPatients({ action: 'list' }, bindingId)
      if (!current()) return
      if (result.ok === false) {
        if (result.error === 'bindingChanged') onBindingChanged()
        else setFailure({ message: result.error, retry: () => void load() })
      } else if (result.bindingId === bindingId) setData(result)
    } catch {
      if (current()) setFailure({ message: 'connectionError', retry: () => void load() })
    } finally {
      if (current()) setLoading(false)
    }
  }

  async function mutate(request: PatientRequest, onSaved?: () => void) {
    const retry = () => { void mutate(request, onSaved) }
    const revision = ++version.current
    const current = () => revision === version.current
    setLoading(false)
    setWriting(true)
    setFailure(undefined)
    try {
      const result = await reqPatients(request, bindingId)
      if (!current()) return
      if (result.ok === false) {
        if (result.error === 'bindingChanged') onBindingChanged()
        else setFailure({
          message: result.error,
          retry: ['patientWriteFailed', 'patientPathInvalid', 'patientConflict'].includes(result.error) ? retry : undefined,
        })
      } else if (result.bindingId === bindingId) {
        setData(result)
        onSaved?.()
      }
    } catch {
      if (current()) setFailure({ message: 'connectionError', retry })
    } finally {
      if (current()) setWriting(false)
    }
  }

  return { data, loading, writing, failure, mutate, clearFailure: () => setFailure(undefined) }
}

export type PatientView = ReturnType<typeof usePatients>

function operationId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function Patients({ t, view }: { t: Translate; view: PatientView }) {
  const nameId = useId()
  const keyId = useId()
  const nameInput = useRef<HTMLInputElement>(null)
  const [adding, setAdding] = useState(false)
  const [deleting, setDeleting] = useState<Patient>()
  const [names, setNames] = useState({ name: '', key: '' })
  const { data, loading, writing, failure, mutate, clearFailure } = view
  const busy = loading || writing
  const nameInvalid = failure?.message === 'patientNameInvalid'
  const keyInvalid = failure?.message === 'patientKeyInvalid' || failure?.message === 'patientKeyExists'
  useEffect(() => {
    if (adding) nameInput.current?.focus()
  }, [adding])

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void mutate({ action: 'add', ...names, operationId: operationId() }, () => {
      setNames({ name: '', key: '' })
      setAdding(false)
    })
  }

  return (
    <div className="health-stack">
      {!data && !failure && <p role="status">{t('patientsLoading')}</p>}
      {data && (
        <section className="health-card health-stack">
          {data.patients.length === 0 ? <p className="health-muted">{t('noPatients')}</p> : (
            <ul className="health-list">
              {data.patients.map(patient => {
                const selected = data.current?.key === patient.key
                return (
                  <li key={patient.key} className="health-patient">
                    <div><strong>{patient.name}</strong><span className="health-muted">{patient.key}</span></div>
                    <div className="health-actions">
                      <button type="button" disabled={busy || selected} aria-pressed={selected}
                        onClick={() => void mutate({ action: 'select', key: patient.key })}>
                        {t(selected ? 'selectedPatient' : 'selectPatient')}
                      </button>
                      <button type="button" disabled={busy} aria-label={`${t('delete')} ${patient.name}`}
                        onClick={() => setDeleting(patient)}>{t('delete')}</button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
          {!adding && <div className="health-actions"><button type="button" className="health-primary" disabled={busy}
            onClick={() => { clearFailure(); setAdding(true) }}>{t('addPatient')}</button></div>}
        </section>
      )}
      {adding && (
        <form className="health-card health-stack" onSubmit={add}>
          <h2>{t('addPatient')}</h2>
          <label htmlFor={nameId}>{t('patientName')}</label>
          <input id={nameId} ref={nameInput} value={names.name} disabled={busy} required
            aria-invalid={nameInvalid || undefined} aria-describedby={nameInvalid ? `${nameId}-error` : undefined}
            onChange={event => { setNames({ ...names, name: event.target.value }); clearFailure() }} />
          {nameInvalid && <p id={`${nameId}-error`} className="health-feedback" role="alert">{t(failure.message)}</p>}
          <label htmlFor={keyId}>{t('patientKey')}</label>
          <input id={keyId} value={names.key} disabled={busy} required aria-invalid={keyInvalid || undefined}
            aria-describedby={keyInvalid ? `${keyId}-help ${keyId}-error` : `${keyId}-help`}
            autoCapitalize="none" spellCheck={false}
            onChange={event => { setNames({ ...names, key: event.target.value }); clearFailure() }} />
          {keyInvalid && <p id={`${keyId}-error`} className="health-feedback" role="alert">{t(failure.message)}</p>}
          <p id={`${keyId}-help`} className="health-muted">{t('patientKeyHelp')}</p>
          <div className="health-actions">
            <button type="submit" className="health-primary" disabled={busy || !!failure?.retry}>{t('save')}</button>
            <button type="button" disabled={writing} onClick={() => { setAdding(false); clearFailure() }}>{t('cancel')}</button>
          </div>
        </form>
      )}
      {failure && (!adding || (!nameInvalid && !keyInvalid)) && <RequestError message={failure.message} retry={busy ? undefined : failure.retry} t={t} />}
      {writing && <p role="status">{t('patientsSaving')}</p>}
      {deleting && (
        <ConfirmAction
          title={`${t('deletePatient')} · ${deleting.name} (${deleting.key})`}
          confirm={t('delete')}
          onCancel={() => setDeleting(undefined)}
          onConfirm={() => {
            void mutate({ action: 'delete', key: deleting.key, operationId: operationId() })
            setDeleting(undefined)
          }}
          t={t}
        >{t('patientDeleteNotice')}</ConfirmAction>
      )}
    </div>
  )
}
