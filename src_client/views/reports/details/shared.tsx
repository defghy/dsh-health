import React, { useState } from 'react'
import { reqChangeReport } from '@client/api'
import { RequestError } from '@client/components/Controls'
import { getCurrentPatientKey } from '@client/store/patients'
import type { DietReport, SelfReport } from '@host/types'
import { useApp } from '@client/global'
import { useModal } from '@client/hooks/useModal'
import { fieldLabels } from '@client/views/reports/const'

export type Props<T> = {
  report: T
  refreshReports: () => void
  close: () => void
}

// 自述与饮食共用删除确认，成功后关闭详情并刷新列表。
export function useDeleteReport({ report, close, refreshReports }: Props<SelfReport | DietReport>) {
  const { t } = useApp()
  const { confirm } = useModal()
  const [patientKey] = useState(getCurrentPatientKey)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState<string>()
  const diet = report.type === 'diet'

  async function remove() {
    const action = await confirm({
      title: diet ? t('删除饮食记录') : t('删除自述'),
      content: diet ? t('确定删除这条饮食记录吗？') : t('确定删除这条自述吗？'),
      confirmText: t('删除'), danger: true,
    })
    if (action !== 'confirm') return
    setDeleting(true)
    try {
      const result = await reqChangeReport({ op: 'delete', type: report.type, patientKey, id: report.id })
      if (result.ok === false) return setError(result.error)
      close()
      refreshReports()
    } catch {
      setError('connectionError')
    } finally {
      setDeleting(false)
    }
  }

  return {
    deleting,
    deleteButton: <AntButton size="small" color="danger" fill="none" loading={deleting} onClick={remove}>{t('删除')}</AntButton>,
    deleteError: error && <RequestError message={error} />,
  }
}

type Keys = readonly (keyof typeof fieldLabels)[]

export const hasText = (value?: string) => typeof value === 'string' && !!value.trim()

export const hasAnyText = (data: object, keys: Keys) => keys.some(key => hasText(data[key]))

// 按字段渲染带标题的段落，空值跳过。
export function Sections({ data, keys }: { data: object; keys: Keys }) {
  const { t } = useApp()
  return <>{keys.filter(key => hasText(data[key])).map(key =>
    <section key={key}><h3>{t(fieldLabels[key])}</h3><p>{data[key]}</p></section>)}</>
}

// 渲染 <dl> 内的字段项，空值跳过。
export function Fields({ data, keys }: { data: object; keys: Keys }) {
  const { t } = useApp()
  return <>{keys.map(key => {
    const value = data[key]
    const text = typeof value === 'boolean' ? t(value ? '是' : '否') : value
    return hasText(text) && <div key={key}><dt>{t(fieldLabels[key])}</dt><dd>{text}</dd></div>
  })}</>
}
