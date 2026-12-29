import React from 'react'
import { DetailLayout } from './DetailLayout'
import { useApp } from '@client/global'
import type { MedicalRecord } from '@host/types'
import { Medicines } from './Medicines'
import { type Props, hasText, hasAnyText, Sections } from './shared'

// 病历中的处理意见仅在至少一项有内容时展示。
export function DetailRecord({ report, close }: Props<MedicalRecord>) {
  const { t } = useApp()
  const diags = report.diags?.filter(hasText)
  const plan = report.plan
  const beforeKeys = ['exams', 'labs'] as const
  const afterKeys = ['treatment', 'advice'] as const
  const meds = plan?.meds
  const hasPlan = !!plan && (hasAnyText(plan, beforeKeys) || !!meds?.length || hasAnyText(plan, afterKeys))
  const content = <>
    <Sections data={report} keys={['complaint', 'presentHx', 'pastHx', 'drugAllergy', 'physicalExam', 'auxExam']} />
    {!!diags?.length && <section><h3>{t(`诊断`)}</h3>
      {diags.map((value, index) => <p key={index}>{value}</p>)}
    </section>}
    {hasPlan && <section>
      <h3>{t(`处理意见`)}</h3>
      <Sections data={plan} keys={beforeKeys} />
      {!!meds?.length && <section><h3>{t(`处方明细`)}</h3>
        <Medicines items={meds} />
      </section>}
      <Sections data={plan} keys={afterKeys} />
    </section>}
  </>
  return <DetailLayout report={report} title={report.name} content={content} onBack={close} />
}
