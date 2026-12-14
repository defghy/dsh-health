import React, { useEffect, useId, useState } from 'react'
import type { Patient } from '@host/types'
import { Progress, RequestError } from '@client/components/Controls'
import { useModal } from '@client/components/useModal'
import type { Translate } from '@client/components/Controls'
import { loadPatients, usePatients } from '@client/store/patients'

function operationId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
}

/** 患者管理页，展示患者列表，支持新增、删除和切换当前患者。 */
export function Patients({ t }: { t: Translate }) {
  const { data, loading, writing, failure, mutate, clearFailure } = usePatients()
  const formName = useId()
  const [form] = AntForm.useForm()
  const [adding, setAdding] = useState(false)
  const { confirm } = useModal(t)
  const busy = loading || writing
  const nameInvalid = failure?.message === 'patientNameInvalid'
  const keyInvalid = failure?.message === 'patientKeyInvalid' || failure?.message === 'patientKeyExists'
  useEffect(() => { void loadPatients() }, [])

  async function confirmDelete(patient: Patient) {
    const result = await confirm({
      title: `${t('deletePatient')} · ${patient.name} (${patient.key})`,
      content: t('patientDeleteNotice'),
      confirmText: t('delete'),
      danger: true,
    })
    if (result === 'confirm') await mutate({ action: 'delete', key: patient.key, operationId: operationId() })
  }

  function add({ name, key }: Pick<Patient, 'name' | 'key'>) {
    void mutate({ action: 'add', name, key, operationId: operationId() }, () => {
      form.resetFields()
      setAdding(false)
    })
  }

  return (
    <div className="health-stack">
      {!data && !failure && <Progress label={t('patientsLoading')} />}
      {data && (
        <AntCard className="health-card" bodyClassName="health-stack">
          {data.patients.length === 0 ? <p className="health-muted">{t('noPatients')}</p> : (
            <AntList className="health-inset-list">
              {data.patients.map(patient => {
                const selected = data.current?.key === patient.key
                return (
                  <AntList.Item key={patient.key} description={patient.key} extra={
                    <div className="health-actions">
                      <AntButton size="small" disabled={busy || selected} aria-pressed={selected}
                        onClick={() => void mutate({ action: 'select', key: patient.key })}>
                        {t(selected ? 'selectedPatient' : 'selectPatient')}
                      </AntButton>
                      <AntButton size="small" color="danger" fill="outline" disabled={busy}
                        aria-label={`${t('delete')} ${patient.name}`}
                        onClick={() => confirmDelete(patient)}>{t('delete')}</AntButton>
                    </div>
                  }>
                    <strong>{patient.name}</strong>
                  </AntList.Item>
                )
              })}
            </AntList>
          )}
          {!adding && <div className="health-actions"><AntButton color="primary" disabled={busy}
            onClick={() => { clearFailure(); setAdding(true) }}>{t('addPatient')}</AntButton></div>}
        </AntCard>
      )}
      {adding && (
        <AntCard className="health-card" bodyClassName="health-stack">
          <h2>{t('addPatient')}</h2>
          <AntForm
            className="health-form"
            name={formName}
            form={form}
            onFinish={add}
            onValuesChange={clearFailure}
            footer={(
              <div className="health-actions">
                <AntButton type="submit" color="primary" disabled={busy || !!failure?.retry}>{t('save')}</AntButton>
                <AntButton disabled={writing} onClick={() => { setAdding(false); clearFailure() }}>{t('cancel')}</AntButton>
              </div>
            )}
          >
            <AntForm.Item
              name="name"
              label={t('patientName')}
              rules={[{ required: true, whitespace: true, message: t('patientNameInvalid') }]}
              description={(
                <>
                  {nameInvalid && <p className="health-feedback" role="alert">{t(failure.message)}</p>}
                  <p className="health-muted">{t('patientNameHelp')}</p>
                </>
              )}
            >
              <AntInput className={nameInvalid ? 'health-input health-input-error' : 'health-input'}
                placeholder="张三" autoFocus disabled={busy} />
            </AntForm.Item>
            <AntForm.Item
              name="key"
              label={t('patientKey')}
              rules={[{ required: true, whitespace: true, message: t('patientKeyRequired') }]}
              description={(
                <>
                  {keyInvalid && <p className="health-feedback" role="alert">{t(failure.message)}</p>}
                  <p className="health-muted">{t('patientKeyHelp')}</p>
                </>
              )}
            >
              <AntInput className={keyInvalid ? 'health-input health-input-error' : 'health-input'}
                placeholder="zhangsan" disabled={busy} autoCapitalize="none" autoCorrect="off" />
            </AntForm.Item>
          </AntForm>
        </AntCard>
      )}
      {failure && (!adding || (!nameInvalid && !keyInvalid)) && <RequestError message={failure.message} retry={busy ? undefined : failure.retry} t={t} />}
      {writing && <Progress label={t('patientsSaving')} />}
      <style>{styles}</style>
    </div>
  )
}

const styles = `
.health-panel {
  .health-input-error { border-color: var(--adm-color-danger); }
}
`
