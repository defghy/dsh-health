import React from 'react'
import { appEl, useApp } from '@client/global'
import { ReportType, type HealthReport, type LabReport, type ExaminationReport,
  type MedicalRecord, type PrescriptionItem, type PrescriptionReport } from '@host/types'
import { isAbnormalFlag, reportMeta } from './reportModel'
import { ReportTypeTag } from './ReportTypeTag'

type Props<T> = { report: T }
const fieldLabels = {
  date: '归档日期',
  reportNo: '报告编号',
  orderNo: '申请单号',
  hospital: '医院',
  patientName: '患者姓名',
  patientNo: '患者编号',
  sex: '性别',
  age: '年龄',
  visit: '就诊类型',
  recordNo: '病历号',
  outpatientNo: '门诊号',
  inpatientNo: '住院号',
  ward: '病区',
  bedNo: '床号',
  orderDept: '开单科室',
  orderDr: '开单医师',
  dept: '执行或就诊科室',
  reporter: '报告人',
  reviewer: '审核人',
  orderDiag: '开单诊断',
  urgent: '是否加急',
  method: '方法',
  orderedAt: '开单时间',
  reportedAt: '报告时间',
  reviewedAt: '审核时间',
  publishedAt: '发布时间',
  notes: '备注',
  sample: '标本',
  sampleNo: '标本编号',
  sampleState: '标本状态',
  collectedAt: '采集时间',
  receivedAt: '接收时间',
  testedAt: '检测时间',
  tester: '检测人',
  examAt: '检查时间',
  examiner: '检查执行人',
  visitedAt: '就诊时间',
  physician: '签名医师',
  category: '处方类别',
  copyType: '联别',
  institutionCode: '定点医疗机构编码',
  pickupCode: '取药码',
  paymentType: '费别',
  allergyTest: '过敏试验',
  pharmacy: '药房',
  dispenser: '发药人',
  referenceAmount: '参考金额',
  name: '名称',
  abbr: '缩写',
  result: '结果',
  unit: '单位',
  flag: '异常',
  refRange: '参考范围',
  lod: '检出下限',
  loq: '定量下限',
  part: '检查部位',
  resView: '检查所见',
  resDiag: '诊断意见',
  resAdvice: '后续建议',
  chiefComplaint: '主诉',
  presentIllness: '现病史',
  pastMedicalHistory: '既往史',
  drugAllergyHistory: '药物过敏史',
  physicalExamination: '体格检查',
  auxiliaryExaminations: '辅助检查',
  examinations: '检查项目',
  labTests: '检验项目',
  treatment: '治疗',
  instructions: '嘱托',
  specification: '规格',
  quantity: '数量',
  pharmacistAdvice: '药师提示',
}

const hasText = (value?: string) => typeof value === 'string' && !!value.trim()

function useSections() {
  const { t } = useApp()
  return function sections(data: object, keys: readonly (keyof typeof fieldLabels)[]) {
    return keys.filter(key => hasText(data[key])).map(key =>
      <section key={key}><h3>{t(fieldLabels[key])}</h3><p>{data[key]}</p></section>)
  }
}

function useFields() {
  const { t } = useApp()
  return function fields(data: object, keys: readonly (keyof typeof fieldLabels)[]) {
    return keys.map(key => {
      const value = data[key]
      const text = typeof value === 'boolean' ? t(value ? '是' : '否') : value
      return hasText(text) && <div key={key}><dt>{t(fieldLabels[key])}</dt><dd>{text}</dd></div>
    })
  }
}

const columns = ['name', 'abbr', 'result', 'unit', 'flag', 'refRange'] as const

function LabDetail({ report }: Props<LabReport>) {
  const { t } = useApp()
  if (!report.items?.length) return null
  return <div className="report-table">
    <table>
      <thead><tr>{columns.map(key => <th key={key}>{t(fieldLabels[key])}</th>)}</tr></thead>
      <tbody>{report.items.map((item, index) =>
        <tr key={index} className={isAbnormalFlag(item.flag) ? 'report-abnormal' : undefined}>
          {columns.map(key => <td key={key}>{hasText(item[key]) ? item[key] : '—'}</td>)}
        </tr>)}</tbody>
    </table>
  </div>
}

function ExamDetail({ report }: Props<ExaminationReport>) {
  const sections = useSections()
  return <>{sections(report, ['part', 'resView', 'resDiag', 'resAdvice'])}</>
}

function Medicines({ items }: { items: PrescriptionItem[] }) {
  const fields = useFields()
  return <>{items?.map((item, index) => {
    const usage = hasText(item.usage) ? item.usage
      : [item.dose, item.frequency, item.route, item.duration].filter(hasText).join(' ')
    return <article key={index}>
      <strong>{item.name}</strong>
      {usage && <p>{usage}</p>}
      <dl>{fields(item, ['specification', 'quantity', 'notes'])}</dl>
    </article>
  })}</>
}

// 病历中的处理意见仅在至少一项有内容时展示。
function RecordDetail({ report }: Props<MedicalRecord>) {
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

function PrescriptionDetail({ report }: Props<PrescriptionReport>) {
  const sections = useSections()
  return <>
    <Medicines items={report.items} />
    {sections(report, ['pharmacistAdvice'])}
  </>
}

const commonFields = ['date', 'hospital', 'dept', 'patientName', 'patientNo', 'sex', 'age', 'visit',
  'recordNo', 'outpatientNo', 'inpatientNo', 'ward', 'bedNo', 'reportNo', 'orderNo', 'orderDept',
  'orderDr', 'reporter', 'reviewer', 'orderDiag', 'urgent', 'method', 'orderedAt', 'reportedAt',
  'reviewedAt', 'publishedAt', 'notes'] as const
const extraFields = {
  lab: ['sample', 'sampleNo', 'sampleState', 'collectedAt', 'receivedAt', 'testedAt', 'tester'],
  exam: ['examAt', 'examiner'],
  record: ['visitedAt', 'physician'],
  prescription: ['category', 'copyType', 'institutionCode', 'pickupCode', 'paymentType', 'allergyTest',
    'pharmacy', 'dispenser', 'referenceAmount'],
} as const
const itemFields = ['method', 'sample', 'lod', 'loq', 'notes'] as const

function BasicInfo({ report }: Props<HealthReport>) {
  const fields = useFields()
  const { t } = useApp()
  return <AntCollapse>
    <AntCollapse.Panel key="basic" title={t(`基础信息`)}>
      <dl>
        <div><dt>{t(`类型`)}</dt><dd><ReportTypeTag type={report.type} /></dd></div>
        {fields(report, commonFields)}
        {fields(report, extraFields[report.type])}
      </dl>
      {report.type === ReportType.lab && report.items?.map((item, index) =>
        itemFields.some(key => hasText(item[key])) && <section key={index}>
          <h3>{item.name}</h3><dl>{fields(item, itemFields)}</dl>
        </section>)}
    </AntCollapse.Panel>
  </AntCollapse>
}

// 每次打开挂载新的弹窗，正文滚动位置和折叠状态随关闭一起释放。
export function ReportDetail({ report, onClose }: { report: HealthReport; onClose: () => void }) {
  const { t } = useApp()
  const { color } = reportMeta[report.type]
  return <AntPopup visible getContainer={() => appEl} className="report-popup" mask={false}>
    <div className="report-heading" style={{ borderColor: color }}>
      <h2>{report.name}</h2><ReportTypeTag type={report.type} />
      <AntButton size="small" ref={button => button?.nativeElement?.focus({ preventScroll: true })} onClick={onClose}>{t(`关闭`)}</AntButton>
    </div>
    <div className="report-body">
      {report.type === ReportType.lab && <LabDetail report={report} />}
      {report.type === ReportType.exam && <ExamDetail report={report} />}
      {report.type === ReportType.record && <RecordDetail report={report} />}
      {report.type === ReportType.prescription && <PrescriptionDetail report={report} />}
      <BasicInfo report={report} />
    </div>
  </AntPopup>
}
