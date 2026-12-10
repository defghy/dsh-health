import React, { useEffect, useId, useState } from 'react'
import type { FormEvent } from 'react'
import type { Patient } from '../../types/health'
import { ConfirmAction, Progress, RequestError, RequiredInput } from '../components/Controls'
import type { Translate } from '../components/Controls'
import { loadPatients, usePatients } from '../store/patients'

function operationId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
}

/** 患者管理页，展示患者列表，支持新增、删除和切换当前患者。 */
export function Patients({ t }: { t: Translate }) {
  const { data, loading, writing, failure, mutate, clearFailure } = usePatients()
  const nameId = useId()
  const keyId = useId()
  const [adding, setAdding] = useState(false)
  const [deleting, setDeleting] = useState<Patient>()
  const [names, setNames] = useState({ name: '', key: '' })
  const busy = loading || writing
  const nameInvalid = failure?.message === 'patientNameInvalid'
  const keyInvalid = failure?.message === 'patientKeyInvalid' || failure?.message === 'patientKeyExists'
  useEffect(() => { void loadPatients() }, [])

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void mutate({ action: 'add', ...names, operationId: operationId() }, () => {
      setNames({ name: '', key: '' })
      setAdding(false)
    })
  }

  return (
    <div className="health-stack">
      {!data && !failure && <Progress label={t('patientsLoading')} />}
      {data && (
        <AntCard className="health-card" bodyClassName="health-stack">
          {data.patients.length === 0 ? <p className="health-muted">{t('noPatients')}</p> : (
            <ul className="health-list">
              {data.patients.map(patient => {
                const selected = data.current?.key === patient.key
                return (
                  <li key={patient.key} className="health-patient">
                    <div><strong>{patient.name}</strong><span className="health-muted">{patient.key}</span></div>
                    <div className="health-actions">
                      <AntButton size="small" disabled={busy || selected} aria-pressed={selected}
                        onClick={() => void mutate({ action: 'select', key: patient.key })}>
                        {t(selected ? 'selectedPatient' : 'selectPatient')}
                      </AntButton>
                      <AntButton size="small" color="danger" fill="outline" disabled={busy}
                        aria-label={`${t('delete')} ${patient.name}`}
                        onClick={() => setDeleting(patient)}>{t('delete')}</AntButton>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
          {!adding && <div className="health-actions"><AntButton color="primary" disabled={busy}
            onClick={() => { clearFailure(); setAdding(true) }}>{t('addPatient')}</AntButton></div>}
        </AntCard>
      )}
      {adding && (
        <AntCard className="health-card">
          <form className="health-stack" onSubmit={add}>
            <h2>{t('addPatient')}</h2>
            <label htmlFor={nameId}>{t('patientName')}</label>
            <RequiredInput id={nameId} autoFocus value={names.name} disabled={busy}
              invalid={nameInvalid} describedBy={nameInvalid ? `${nameId}-error` : undefined}
              onChange={name => { setNames({ ...names, name }); clearFailure() }} />
            {nameInvalid && <p id={`${nameId}-error`} className="health-feedback" role="alert">{t(failure.message)}</p>}
            <label htmlFor={keyId}>{t('patientKey')}</label>
            <RequiredInput id={keyId} value={names.key} disabled={busy} invalid={keyInvalid}
              describedBy={keyInvalid ? `${keyId}-help ${keyId}-error` : `${keyId}-help`}
              autoCapitalize="none" spellCheck={false}
              onChange={key => { setNames({ ...names, key }); clearFailure() }} />
            {keyInvalid && <p id={`${keyId}-error`} className="health-feedback" role="alert">{t(failure.message)}</p>}
            <p id={`${keyId}-help`} className="health-muted">{t('patientKeyHelp')}</p>
            <div className="health-actions">
              <AntButton type="submit" color="primary" disabled={busy || !!failure?.retry}>{t('save')}</AntButton>
              <AntButton disabled={writing} onClick={() => { setAdding(false); clearFailure() }}>{t('cancel')}</AntButton>
            </div>
          </form>
        </AntCard>
      )}
      {failure && (!adding || (!nameInvalid && !keyInvalid)) && <RequestError message={failure.message} retry={busy ? undefined : failure.retry} t={t} />}
      {writing && <Progress label={t('patientsSaving')} />}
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
