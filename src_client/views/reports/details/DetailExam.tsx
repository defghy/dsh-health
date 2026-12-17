import React from 'react'
import type { ExaminationReport } from '@host/types'
import { type Props, Sections } from './shared'

export function DetailExam({ report }: Props<ExaminationReport>) {
  return <Sections data={report} keys={['part', 'resView', 'resDiag', 'resAdvice']} />
}
