import React from 'react'
import type { PrescriptionReport } from '@host/types'
import { Medicines } from './Medicines'
import { type Props, useSections } from './shared'

export function DetailPrescription({ report }: Props<PrescriptionReport>) {
  const sections = useSections()
  return <>
    <Medicines items={report.items} />
    {sections(report, ['pharmacistAdvice'])}
  </>
}
