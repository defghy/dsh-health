import React from 'react'
import { useApp } from '@client/global'

export type Props<T> = { report: T }
export const fieldLabels = {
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

export const hasText = (value?: string) => typeof value === 'string' && !!value.trim()

export function useSections() {
  const { t } = useApp()
  return function sections(data: object, keys: readonly (keyof typeof fieldLabels)[]) {
    return keys.filter(key => hasText(data[key])).map(key =>
      <section key={key}><h3>{t(fieldLabels[key])}</h3><p>{data[key]}</p></section>)
  }
}

export function useFields() {
  const { t } = useApp()
  return function fields(data: object, keys: readonly (keyof typeof fieldLabels)[]) {
    return keys.map(key => {
      const value = data[key]
      const text = typeof value === 'boolean' ? t(value ? '是' : '否') : value
      return hasText(text) && <div key={key}><dt>{t(fieldLabels[key])}</dt><dd>{text}</dd></div>
    })
  }
}
