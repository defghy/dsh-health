import React, { useState } from 'react'
import { Toast as AntToast } from 'antd-mobile'
import enUS from 'antd-mobile/es/locales/en-US'
import zhCN from 'antd-mobile/es/locales/zh-CN'
import { parseISO, startOfDay } from 'date-fns'
import { reqChangeReport } from '@client/api'
import { RequestError } from '@client/components/Controls'
import { appEl, useApp } from '@client/global'
import { getCurrentPatientKey } from '@client/store/patients'
import type { DateTime, SelfReport } from '@host/types'
import { formatDateTime } from '@host/common'
import { SelfReportPanel } from '@client/views/reports/self/SelfReportPanel'

type Props = {
  report?: SelfReport
  onSaved?: (report: SelfReport) => void
  close: () => void
}

// 新增时默认从今天零点开始，编辑时回填原值。
export function SelfReportForm({ report, onSaved, close }: Props) {
  const { t } = useApp()
  const [patientKey] = useState(getCurrentPatientKey)
  const [startTime, setStart] = useState(() => report?.startTime ?? formatDateTime(startOfDay(new Date())))
  const [endTime, setEnd] = useState(() => report ? report.endTime ?? null : formatDateTime(new Date()))
  const [content, setContent] = useState(report?.content ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const reversed = endTime != null && startTime > endTime

  async function save() {
    setSaving(true)
    try {
      const data = { startTime, endTime, content: content.trim() }
      const result = await reqChangeReport(report ? {
        op: 'update', type: 'self', patientKey, id: report.id,
        data: {
          startTime: startTime !== report.startTime ? startTime : undefined,
          endTime: endTime !== (report.endTime ?? null) ? endTime : undefined,
          content: data.content !== report.content ? data.content : undefined,
        },
      } : { op: 'add', type: 'self', patientKey, data })
      if (result.ok === false) return setError(result.error)
      if (result.report?.type === 'self') onSaved?.(result.report)
      close()
      AntToast.show({ getContainer: appEl, content: t('保存成功') })
    } catch {
      setError('connectionError')
    } finally {
      setSaving(false)
    }
  }

  function field(label: string, value: DateTime | null, change: (time: DateTime) => void, clear?: () => void) {
    return <div className="health-actions">
      <span>{label}</span>
      <AntDatePicker title={label} precision="minute" value={value == null ? null : parseISO(value)}
        min={new Date(1960, 0, 1)} max={new Date()} onConfirm={date => change(formatDateTime(date))}
        getContainer={() => appEl} destroyOnClose closeOnMaskClick mouseWheel>
        {(_, actions) => <AntButton size="small" onClick={actions.open} disabled={saving}>
          {value ?? t('请选择')} ▾
        </AntButton>}
      </AntDatePicker>
      {clear && value != null && <AntButton size="mini" fill="none" disabled={saving}
        aria-label={t('清除') + ' ' + label} onClick={clear}>{t('清除')}</AntButton>}
    </div>
  }

  return <AntConfigProvider locale={t('reportLocale') === 'en' ? enUS : zhCN}>
    <SelfReportPanel>
      <style href="dsh-health-self-report-form" precedence="default">{css}</style>
      <h2>{report ? t('编辑自述') : t('患者自述')}</h2>
      {field(t('开始'), startTime, setStart)}
      {field(t('结束'), endTime, setEnd, () => setEnd(null))}
      {reversed && <div role="alert">{t('结束时间不能早于开始时间')}</div>}
      <label>{t('症状')}
        <AntTextArea rows={6} value={content} onChange={setContent} disabled={saving}
          placeholder={t('例如：腹痛、胃痛、头晕，饭后症状加重……')} />
      </label>
      {error && <RequestError message={error} />}
      <div className="health-actions">
        <AntButton disabled={saving} onClick={close}>{t('取消')}</AntButton>
        <AntButton color="primary" loading={saving} disabled={!content.trim() || reversed} onClick={save}>{t('保存')}</AntButton>
      </div>
    </SelfReportPanel>
  </AntConfigProvider>
}

const css = `
  .health-wrap > .health-panel .self-report-panel .adm-text-area {
    box-sizing: border-box;
    padding: 10px;
    border: 1px solid var(--adm-color-border);
    border-radius: var(--adm-radius-m);
  }
`
