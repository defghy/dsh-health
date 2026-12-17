import React from 'react'
import { CloseCircleFill, LeftOutline } from 'antd-mobile-icons'
import { appEl, useApp } from '@client/global'
import { ReportType, type HealthReport } from '@host/types'
import { reportMeta } from './reportModel'
import { ReportTypeTag } from './ReportTypeTag'
import { type Props, hasText, useFields } from '@client/views/reports/details/shared'
import { DetailLab } from '@client/views/reports/details/DetailLab'
import { DetailExam } from '@client/views/reports/details/DetailExam'
import { DetailRecord } from '@client/views/reports/details/DetailRecord'
import { DetailPrescription } from '@client/views/reports/details/DetailPrescription'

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

const detailComponents = {
  [ReportType.lab]: DetailLab,
  [ReportType.exam]: DetailExam,
  [ReportType.record]: DetailRecord,
  [ReportType.prescription]: DetailPrescription,
} satisfies { [T in ReportType]: React.FC<Props<Extract<HealthReport, { type: T }>>> }

// 每次打开挂载新的弹窗，正文滚动位置和折叠状态随关闭一起释放。
export function ReportDetail({ report, onClose }: { report: HealthReport; onClose: () => void }) {
  const { t } = useApp()
  const { color } = reportMeta[report.type]
  const Detail = detailComponents[report.type] as React.FC<Props<HealthReport>>
  return <AntPopup visible getContainer={() => appEl} className="report-popup" mask={false}>
    <div className="report-heading" style={{ borderColor: color }}>
      <AntButton fill="none" aria-label={t(`返回`)} onClick={onClose}>
        <LeftOutline aria-hidden="true" />
      </AntButton>
      <div className="report-title">
        <ReportTypeTag type={report.type} />
        <h2>{report.name}</h2>
      </div>
    </div>
    <div className="report-body">
      <Detail report={report} />
      <BasicInfo report={report} />
    </div>
  </AntPopup>
}
