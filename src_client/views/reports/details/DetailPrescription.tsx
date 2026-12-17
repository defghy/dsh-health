import React from 'react'
import type { PrescriptionReport } from '@host/types'
import { Medicines } from './Medicines'
import { type Props, Sections } from './shared'

export function DetailPrescription({ report }: Props<PrescriptionReport>) {
  return <>
    <Medicines items={report.items} />
    <Sections data={report} keys={['pharmacistAdvice']} />
  </>
}
