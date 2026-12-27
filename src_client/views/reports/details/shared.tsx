import React from 'react'
import { useApp } from '@client/global'
import type { useModal } from '@client/hooks/useModal'
import { fieldLabels } from '@client/views/reports/const'

export type Props<T> = {
  report: T
  modal: ReturnType<typeof useModal>
  refreshReports: () => void
  close: () => void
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
