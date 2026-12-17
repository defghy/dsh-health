import React from 'react'
import { useApp } from '@client/global'
import { fieldLabels } from '@client/views/reports/const'

export type Props<T> = { report: T }

export const hasText = (value?: string) => typeof value === 'string' && !!value.trim()

export function useSections() {
  const { t } = useApp()
  return function sections(data: object, keys: readonly (keyof typeof fieldLabels)[]) {
    return keys.filter(key => hasText(data[key])).map(key =>
      <section key={key}><h3>{t(fieldLabels[key])}</h3><p>{data[key]}</p></section>)
  }
}

export function useFields() {
  const { t } = useApp()
  return function fields(data: object, keys: readonly (keyof typeof fieldLabels)[]) {
    return keys.map(key => {
      const value = data[key]
      const text = typeof value === 'boolean' ? t(value ? '是' : '否') : value
      return hasText(text) && <div key={key}><dt>{t(fieldLabels[key])}</dt><dd>{text}</dd></div>
    })
  }
}
