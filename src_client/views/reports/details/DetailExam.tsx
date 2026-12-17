import React from 'react'
import type { ExaminationReport } from '@host/types'
import { type Props, useSections } from './shared'

export function DetailExam({ report }: Props<ExaminationReport>) {
  const sections = useSections()
  return <>{sections(report, ['part', 'resView', 'resDiag', 'resAdvice'])}</>
}
