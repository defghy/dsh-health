import React, { useEffect, useId, useState } from 'react'
import { errorMessages } from '@client/messages'
import type { Patient } from '@host/types'
import { Progress, RequestError } from '@client/components/Controls'
import { useModal } from '@client/hooks/useModal'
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
      title: `${t(`删除患者`)} · ${patient.name} (${patient.key})`,
      content: t(`Host 会先停止当前解析。随后删除该患者的档案条目、原始资料和结构化病历。操作会在本地立即生效，随后同步到 GitHub。`),
      confirmText: t(`删除`),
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
      {!data && !failure && <Progress label={t(`正在读取患者档案…`)} />}
      {data && (
        <AntCard className="health-card" bodyClassName="health-stack">
          {data.patients.length === 0 ? <p className="health-muted">{t(`无患者`)}</p> : (
            <AntList className="health-inset-list">
              {data.patients.map(patient => {
                const selected = data.current?.key === patient.key
                return (
                  <AntList.Item key={patient.key} description={patient.key} extra={
                    <div className="health-actions">
                      <AntButton size="small" disabled={busy || selected} aria-pressed={selected}
                        onClick={() => void mutate({ action: 'select', key: patient.key })}>
                        {t(selected ? '当前患者' : '设为当前')}
                      </AntButton>
                      <AntButton size="small" color="danger" fill="outline" disabled={busy}
                        aria-label={`${t(`删除`)} ${patient.name}`}
                        onClick={() => confirmDelete(patient)}>{t(`删除`)}</AntButton>
                    </div>
                  }>
                    <strong>{patient.name}</strong>
                  </AntList.Item>
                )
              })}
            </AntList>
          )}
          {!adding && <div className="health-actions"><AntButton color="primary" disabled={busy}
            onClick={() => { clearFailure(); setAdding(true) }}>{t(`新增患者`)}</AntButton></div>}
        </AntCard>
      )}
      {adding && (
        <AntCard className="health-card" bodyClassName="health-stack">
          <h2>{t(`新增患者`)}</h2>
          <AntForm
            className="health-form"
            name={formName}
            form={form}
            onFinish={add}
            onValuesChange={clearFailure}
            footer={(
              <div className="health-actions">
                <AntButton type="submit" color="primary" disabled={busy || !!failure?.retry}>{t(`保存`)}</AntButton>
                <AntButton disabled={writing} onClick={() => { setAdding(false); clearFailure() }}>{t(`取消`)}</AntButton>
              </div>
            )}
          >
            <AntForm.Item
              name="name"
              label={t(`姓名`)}
              rules={[{ required: true, whitespace: true, message: t(`姓名不能为空。`) }]}
              description={(
                <>
                  {nameInvalid && <p className="health-feedback" role="alert">{t(errorMessages[failure.message])}</p>}
                  <p className="health-muted">{t(`请填写患者的真实姓名，用于和化验单上的姓名比对。`)}</p>
                </>
              )}
            >
              <AntInput className={nameInvalid ? 'health-input health-input-error' : 'health-input'}
                placeholder="张三" autoFocus disabled={busy} />
            </AntForm.Item>
            <AntForm.Item
              name="key"
              label={t(`英文标识`)}
              rules={[{ required: true, whitespace: true, message: t(`请输入英文标识。`) }]}
              description={(
                <>
                  {keyInvalid && <p className="health-feedback" role="alert">{t(errorMessages[failure.message])}</p>}
                  <p className="health-muted">{t(`用于患者目录命名和唯一标识患者。以小写英文字母开头，可包含小写英文字母、数字、下划线和连字符。保存后固定。`)}</p>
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
      {writing && <Progress label={t(`正在保存本地变更…`)} />}
      <style>{styles}</style>
    </div>
  )
}

const styles = `
.health-panel {
  .health-input-error { border-color: var(--adm-color-danger); }
}
`
