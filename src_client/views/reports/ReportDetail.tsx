import React from 'react'
import { CloseCircleFill, LeftOutline } from 'antd-mobile-icons'
import { appEl, useApp } from '@client/global'
import { ReportType, type HealthReport } from '@host/types'
import { reportMeta } from './reportModel'
import { ReportTag } from './ReportTag'
import { type Props, hasText, Fields } from '@client/views/reports/details/shared'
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

function doctorName(report: HealthReport) {
  if (report.type === ReportType.record) return report.physician || report.orderDr
  if (report.type === ReportType.exam) return report.examiner || report.orderDr
  return report.orderDr
}

// 报告正文之上的摘要行，缺失项省略，全部为空时不渲染。
function ReportSummary({ report }: Props<HealthReport>) {
  const { t } = useApp()
  const dept = report.dept?.trim() || report.orderDept?.trim()
  const doctor = doctorName(report)
  const items = [
    hasText(report.hospital) && <span key="hospital"><span className="report-summary-label">{t(`医院`)}：</span><ReportTag type="hospital" name={report.hospital} /></span>,
    hasText(dept) && <span key="dept"><span className="report-summary-label">{t(`科室`)}：</span><ReportTag type="dept" name={dept} full /></span>,
    hasText(doctor) && <span key="doctor"><span className="report-summary-label">{t(`医生`)}：</span>{doctor}</span>,
    hasText(report.date) && <span key="date"><span className="report-summary-label">{t(`日期`)}：</span>{report.date}</span>,
  ]
  if (!items.some(Boolean)) return null
  return <div className="report-summary">{items}</div>
}

function BasicInfo({ report }: Props<HealthReport>) {
  const { t } = useApp()
  return <AntCollapse>
    <AntCollapse.Panel key="basic" title={t(`基础信息`)}>
      <dl>
        <div><dt>{t(`类型`)}</dt><dd><ReportTag type={report.type} /></dd></div>
        <Fields data={report} keys={commonFields} />
        <Fields data={report} keys={extraFields[report.type]} />
      </dl>
      {report.type === ReportType.lab && report.items?.map((item, index) =>
        itemFields.some(key => hasText(item[key])) && <section key={index}>
          <h3>{item.name}</h3><dl><Fields data={item} keys={itemFields} /></dl>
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
  return <>
    <style href="dsh-health-report-detail" precedence="default">{css}</style>
    <AntPopup visible getContainer={() => appEl} className="report-popup" mask={false}>
      <div className="report-heading" style={{ borderColor: color }}>
        <AntButton fill="none" aria-label={t(`返回`)} onClick={onClose} size="small">
          <LeftOutline aria-hidden="true" />
        </AntButton>
        <div className="report-title">
          <ReportTag type={report.type} />
          <h2>{report.name}</h2>
        </div>
      </div>
      <div className="report-body">
        <ReportSummary report={report} />
        <Detail report={report} />
        <BasicInfo report={report} />
      </div>
    </AntPopup>
  </>
}

const css = `
  .health-wrap > .health-panel {
    /* 限制组件库的 fixed 弹层及遮罩在面板内。 */
    .report-popup {
      position: absolute;
      inset: 0;
      contain: layout;
      touch-action: auto !important;

      .adm-popup-body {
        box-sizing: border-box;
        height: 100%;
        padding-top: var(--dsh-frame-top-clearance, 0px);
        display: flex;
        flex-direction: column;
      }

      .report-heading {
        display: flex;
        align-items: center;
        gap: 8px;
        flex: none;
        padding: 6px 4px;
        border-bottom: 2px solid;

        button { flex: none; }
        .adm-button { width: 28px; height: 28px; min-height: 0; padding: 0; font-size: 22px; }
      }

      .report-title {
        display: block;
        max-height: 4em;
        overflow-y: auto;

        .adm-tag { float: left; margin: 2px 8px 0 0; }
      }
      h2 { max-height: none; overflow: visible; }
    }
    &:has(.report-popup) .health-main { overflow: hidden; }

    .report-body {
      overflow-y: auto;
      overscroll-behavior: contain;
      overflow-wrap: anywhere;
      padding: 16px 8px 32px 4px;
      line-height: 1.6;
      font-size: var(--adm-font-size-7);

      p, dd, strong { white-space: pre-wrap; }
      h3 { margin: 0 0 4px; font-size: 1em; }
      section, article { margin-bottom: 16px; }
      section section { margin: 8px 0 0 12px; }
      dl, dd { margin: 0; }
      dl > div { display: grid; grid-template-columns: 32% 1fr; gap: 8px; padding-block: 4px; }
      dt { color: var(--adm-color-text-secondary); }
    }
    .report-summary {
      display: flex;
      flex-wrap: wrap;
      gap: 4px 16px;
      margin-bottom: 12px;
      font-size: 14px;
      > span { color: var(--adm-color-text); }
      .report-summary-label { color: var(--adm-color-text-secondary); }
      .adm-tag { margin-left: 4px; font-size: 14px; vertical-align: baseline; }
    }
  }
`
