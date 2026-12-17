import React from 'react'
import { useApp } from '@client/global'
import type { ReportType } from '@host/types'
import { reportMeta } from './reportModel'

export function ReportTypeTag({ type }: { type: ReportType }) {
  const { t } = useApp()
  const { color, label } = reportMeta[type]
  return <AntTag color={color}>{t(label)}</AntTag>
}
