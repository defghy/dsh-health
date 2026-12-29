import React from 'react'
import { DetailLayout } from './DetailLayout'
import type { PrescriptionReport } from '@host/types'
import { Medicines } from './Medicines'
import { type Props, Sections } from './shared'

export function DetailPrescription({ report, close }: Props<PrescriptionReport>) {
  const content = <>
    <Medicines items={report.items} />
    <Sections data={report} keys={['rxAdvice']} />
  </>
  return <DetailLayout report={report} title={report.name} content={content} onBack={close} />
}
