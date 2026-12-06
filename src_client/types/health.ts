// 患者档案
export class Patient {
    name: string; // 真实姓名，用于报告核对
    key: string; // 英文标识，用作主键和目录名
}

// 报告共有字段，时间保留原精度
interface ReportBase {
    name: string; // 报告项目名
    date?: string; // 归档日期（YYYY-MM-DD）
    reportNumber?: string; // 报告编号
    orderNumber?: string; // 申请单号
    hospitalName?: string; // 医院名称

    patientKey?: Patient['key']; // 关联患者档案
    patientName?: Patient['name']; // 报告上的患者姓名
    patientSex?: string; // 性别
    patientAge?: string; // 年龄，含单位
    visitType?: string; // 就诊类型
    medicalRecordNumber?: string; // 病历号
    outpatientNumber?: string; // 门诊号
    inpatientNumber?: string; // 住院号
    ward?: string; // 住院病区
    bedNumber?: string; // 床号

    orderingDepartment?: string; // 开单科室
    orderingDoctorName?: string; // 开单医生姓名
    performingDepartment?: string; // 执行科室
    reportingStaffName?: string; // 报告人姓名
    reviewingStaffName?: string; // 审核人姓名
    clinicalDiagnosis?: string; // 开单时的临床诊断
    isUrgent?: boolean; // 是否加急
    method?: string; // 报告共用方法

    orderedAt?: string; // 开单时间
    reportedAt?: string; // 报告时间
    reviewedAt?: string; // 审核时间
    publishedAt?: string; // 发布时间
    notes?: string; // 报告备注
    sourceFiles?: string[]; // 原报告文件路径
}

// 单项检验结果
export interface LabResultItem {
    name: string; // 检验指标名
    abbreviation?: string; // 指标缩写
    result: string; // 结果原文，保留精度和符号
    unit?: string; // 结果单位
    abnormalFlag?: string; // 异常标记
    referenceRange?: string; // 参考范围或判定条件
    method?: string; // 单项检验方法
    specimenType?: string; // 单项标本类型
    detectionLimit?: string; // 检出下限
    lowerQuantificationLimit?: string; // 定量下限
    notes?: string; // 单项备注
}

// 检验单
export interface LabReport extends ReportBase {
    type: 'lab'; // 检验单标记
    specimenType?: string; // 表头标本类型
    specimenNumber?: string; // 标本编号
    specimenCondition?: string; // 标本状态
    collectedAt?: string; // 标本采集时间
    receivedAt?: string; // 标本接收时间
    testedAt?: string; // 实际检测时间
    testedBy?: string; // 检测人姓名
    items: LabResultItem[]; // 按原报告顺序列出结果
}

// 检查单
export interface ExaminationReport extends ReportBase {
    type: 'examination'; // 检查单标记
    bodyPart?: string; // 检查部位
    examinedAt?: string; // 实际检查时间
    examinerName?: string; // 检查执行人姓名
    findings: string; // 检查所见，可含多行
    impression?: string; // 诊断意见或检查结论
    recommendations?: string; // 后续检查或复查建议
}

// 按 type 区分的报告类型
export type HealthReport = LabReport | ExaminationReport;
