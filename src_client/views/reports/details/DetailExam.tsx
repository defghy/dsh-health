import React from 'react'
import { DetailLayout } from './DetailLayout'
import type { ExaminationReport } from '@host/types'
import { type Props, Sections } from './shared'

export function DetailExam({ report, close }: Props<ExaminationReport>) {
  const content = <Sections data={report} keys={['part', 'resView', 'resDiag', 'resAdvice']} />
  return <DetailLayout report={report} title={report.name} content={content} onBack={close} />
}
