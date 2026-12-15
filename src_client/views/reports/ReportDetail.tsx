import React from 'react'
import { appEl } from '@client/global'
import type { Translate } from '@client/components/Controls'
import { ReportType, type HealthReport, type LabReport, type ExaminationReport,
  type MedicalRecord, type PrescriptionItem, type PrescriptionReport } from '@host/types'
import { isAbnormalFlag, reportMeta } from './reportModel'

type Props<T> = { report: T; t: Translate }
const hasText = (value?: string) => typeof value === 'string' && !!value.trim()

function sections(data: object, keys: readonly string[], t: Translate) {
  return keys.filter(key => hasText(data[key])).map(key =>
    <section key={key}><h3>{t('field_' + key)}</h3><p>{data[key]}</p></section>)
}

function fields(data: object, keys: readonly string[], t: Translate) {
  return keys.map(key => {
    const value = data[key]
    const text = typeof value === 'boolean' ? t(value ? 'reportYes' : 'reportNo') : value
    return hasText(text) && <div key={key}><dt>{t('field_' + key)}</dt><dd>{text}</dd></div>
  })
}

const columns = ['name', 'abbr', 'result', 'unit', 'flag', 'refRange'] as const

function LabDetail({ report, t }: Props<LabReport>) {
  if (!report.items?.length) return null
  return <div className="report-table">
    <table>
      <thead><tr>{columns.map(key => <th key={key}>{t('field_' + key)}</th>)}</tr></thead>
      <tbody>{report.items.map((item, index) =>
        <tr key={index} className={isAbnormalFlag(item.flag) ? 'report-abnormal' : undefined}>
          {columns.map(key => <td key={key}>{hasText(item[key]) ? item[key] : '—'}</td>)}
        </tr>)}</tbody>
    </table>
  </div>
}

function ExamDetail({ report, t }: Props<ExaminationReport>) {
  return <>{sections(report, ['part', 'resView', 'resDiag', 'resAdvice'], t)}</>
}

function Medicines({ items, t }: { items: PrescriptionItem[]; t: Translate }) {
  return <>{items?.map((item, index) => {
    const usage = hasText(item.usage) ? item.usage
      : [item.dose, item.frequency, item.route, item.duration].filter(hasText).join(' ')
    return <article key={index}>
      <strong>{item.name}</strong>
      {usage && <p>{usage}</p>}
      <dl>{fields(item, ['specification', 'quantity', 'notes'], t)}</dl>
    </article>
  })}</>
}

// 病历中的处理意见仅在至少一项有内容时展示。
function RecordDetail({ report, t }: Props<MedicalRecord>) {
  const diagnoses = report.diagnoses?.filter(hasText)
  const plan = report.plan
  const before = plan ? sections(plan, ['examinations', 'labTests'], t) : []
  const after = plan ? sections(plan, ['treatment', 'instructions'], t) : []
  const prescriptions = plan?.prescriptions
  return <>
    {sections(report, ['chiefComplaint', 'presentIllness', 'pastMedicalHistory', 'drugAllergyHistory',
      'physicalExamination', 'auxiliaryExaminations'], t)}
    {!!diagnoses?.length && <section><h3>{t('field_diagnoses')}</h3>
      {diagnoses.map((value, index) => <p key={index}>{value}</p>)}
    </section>}
    {!!(before.length || prescriptions?.length || after.length) && <section>
      <h3>{t('field_plan')}</h3>
      {before}
      {!!prescriptions?.length && <section><h3>{t('field_prescriptions')}</h3>
        <Medicines items={prescriptions} t={t} />
      </section>}
      {after}
    </section>}
  </>
}

function PrescriptionDetail({ report, t }: Props<PrescriptionReport>) {
  return <>
    <Medicines items={report.items} t={t} />
    {sections(report, ['pharmacistAdvice'], t)}
  </>
}

const commonFields = ['date', 'hospital', 'dept', 'patientName', 'patientNo', 'sex', 'age', 'visit',
  'recordNo', 'outpatientNo', 'inpatientNo', 'ward', 'bedNo', 'reportNo', 'orderNo', 'orderDept',
  'orderDr', 'reporter', 'reviewer', 'orderDiag', 'urgent', 'method', 'orderedAt', 'reportedAt',
  'reviewedAt', 'publishedAt', 'notes']
const extraFields = {
  lab: ['sample', 'sampleNo', 'sampleState', 'collectedAt', 'receivedAt', 'testedAt', 'tester'],
  exam: ['examAt', 'examiner'],
  record: ['visitedAt', 'physician'],
  prescription: ['category', 'copyType', 'institutionCode', 'pickupCode', 'paymentType', 'allergyTest',
    'pharmacy', 'dispenser', 'referenceAmount'],
}
const itemFields = ['method', 'sample', 'lod', 'loq', 'notes'] as const

function BasicInfo({ report, t }: Props<HealthReport>) {
  return <AntCollapse>
    <AntCollapse.Panel key="basic" title={t('reportBasic')}>
      <dl>
        <div><dt>{t('field_type')}</dt><dd>{t(reportMeta[report.type].label)}</dd></div>
        {fields(report, commonFields, t)}
        {fields(report, extraFields[report.type], t)}
      </dl>
      {report.type === ReportType.lab && report.items?.map((item, index) =>
        itemFields.some(key => hasText(item[key])) && <section key={index}>
          <h3>{item.name}</h3><dl>{fields(item, itemFields, t)}</dl>
        </section>)}
    </AntCollapse.Panel>
  </AntCollapse>
}

// 每次打开挂载新的弹窗，正文滚动位置和折叠状态随关闭一起释放。
export function ReportDetail({ report, t, onClose }: Props<HealthReport> & { onClose: () => void }) {
  const { color, label } = reportMeta[report.type]
  return <AntPopup visible getContainer={() => appEl} className="report-popup" mask={false}>
    <div className="report-heading" style={{ borderColor: color }}>
      <h2>{report.name}</h2><strong style={{ color }}>{t(label)}</strong>
      <AntButton size="small" ref={button => button?.nativeElement?.focus({ preventScroll: true })} onClick={onClose}>{t('reportClose')}</AntButton>
    </div>
    <div className="report-body">
      {report.type === ReportType.lab && <LabDetail report={report} t={t} />}
      {report.type === ReportType.exam && <ExamDetail report={report} t={t} />}
      {report.type === ReportType.record && <RecordDetail report={report} t={t} />}
      {report.type === ReportType.prescription && <PrescriptionDetail report={report} t={t} />}
      <BasicInfo report={report} t={t} />
    </div>
  </AntPopup>
}
