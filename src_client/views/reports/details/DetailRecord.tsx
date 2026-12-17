import React from 'react'
import { useApp } from '@client/global'
import type { MedicalRecord } from '@host/types'
import { Medicines } from './Medicines'
import { type Props, hasText, useSections } from './shared'

// 病历中的处理意见仅在至少一项有内容时展示。
export function DetailRecord({ report }: Props<MedicalRecord>) {
  const sections = useSections()
  const { t } = useApp()
  const diagnoses = report.diagnoses?.filter(hasText)
  const plan = report.plan
  const before = plan ? sections(plan, ['examinations', 'labTests']) : []
  const after = plan ? sections(plan, ['treatment', 'instructions']) : []
  const prescriptions = plan?.prescriptions
  return <>
    {sections(report, ['chiefComplaint', 'presentIllness', 'pastMedicalHistory', 'drugAllergyHistory',
      'physicalExamination', 'auxiliaryExaminations'])}
    {!!diagnoses?.length && <section><h3>{t(`诊断`)}</h3>
      {diagnoses.map((value, index) => <p key={index}>{value}</p>)}
    </section>}
    {!!(before.length || prescriptions?.length || after.length) && <section>
      <h3>{t(`处理意见`)}</h3>
      {before}
      {!!prescriptions?.length && <section><h3>{t(`处方明细`)}</h3>
        <Medicines items={prescriptions} />
      </section>}
      {after}
    </section>}
  </>
}
