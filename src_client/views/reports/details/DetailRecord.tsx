import React from 'react'
import { useApp } from '@client/global'
import type { MedicalRecord } from '@host/types'
import { Medicines } from './Medicines'
import { type Props, hasText, hasAnyText, Sections } from './shared'

// 病历中的处理意见仅在至少一项有内容时展示。
export function DetailRecord({ report }: Props<MedicalRecord>) {
  const { t } = useApp()
  const diagnoses = report.diagnoses?.filter(hasText)
  const plan = report.plan
  const beforeKeys = ['examinations', 'labTests'] as const
  const afterKeys = ['treatment', 'instructions'] as const
  const prescriptions = plan?.prescriptions
  const hasPlan = !!plan && (hasAnyText(plan, beforeKeys) || !!prescriptions?.length || hasAnyText(plan, afterKeys))
  return <>
    <Sections data={report} keys={['chiefComplaint', 'presentIllness', 'pastMedicalHistory', 'drugAllergyHistory',
      'physicalExamination', 'auxiliaryExaminations']} />
    {!!diagnoses?.length && <section><h3>{t(`诊断`)}</h3>
      {diagnoses.map((value, index) => <p key={index}>{value}</p>)}
    </section>}
    {hasPlan && <section>
      <h3>{t(`处理意见`)}</h3>
      <Sections data={plan} keys={beforeKeys} />
      {!!prescriptions?.length && <section><h3>{t(`处方明细`)}</h3>
        <Medicines items={prescriptions} />
      </section>}
      <Sections data={plan} keys={afterKeys} />
    </section>}
  </>
}
