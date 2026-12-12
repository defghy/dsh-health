// 患者档案
export class Patient {
    name: string; // 真实姓名，用于报告核对
    key: string; // 英文标识，用作主键和目录名
}

// 报告共有字段，时间保留原精度
interface ReportBase {
    name: string; // 报告项目名
    date?: string; // 归档日期（YYYY-MM-DD）
    reportNo?: string; // 报告编号
    orderNo?: string; // 申请单号
    hospital?: string; // 医院名称

    patientKey?: Patient['key']; // 关联患者档案
    patientName?: Patient['name']; // 报告上的患者姓名
    sex?: string; // 性别
    age?: string; // 年龄，含单位
    visit?: string; // 就诊类型
    recordNo?: string; // 病历号
    outpatientNo?: string; // 门诊号
    inpatientNo?: string; // 住院号
    ward?: string; // 住院病区
    bedNo?: string; // 床号

    orderDept?: string; // 开单科室
    orderDr?: string; // 开单医生姓名
    dept?: string; // 执行或就诊科室
    reporter?: string; // 报告人姓名
    reviewer?: string; // 审核人姓名
    orderDiag?: string; // 开单时的临床诊断
    urgent?: boolean; // 是否加急
    method?: string; // 报告共用方法

    orderedAt?: string; // 开单时间
    reportedAt?: string; // 报告时间
    reviewedAt?: string; // 审核时间
    publishedAt?: string; // 发布时间
    notes?: string; // 报告备注
    files?: string[]; // 原报告文件路径
}

export enum ReportType {
    lab = 'lab',
    exam = 'exam',
    record = 'record',
}

// 单项检验结果
export interface LabResultItem {
    name: string; // 检验指标名
    abbr?: string; // 指标缩写
    result: string; // 结果原文，保留精度和符号
    unit?: string; // 结果单位
    flag?: string; // 异常标记
    refRange?: string; // 参考范围或判定条件
    method?: string; // 单项检验方法
    sample?: string; // 单项标本类型
    lod?: string; // 检出下限
    loq?: string; // 定量下限
    notes?: string; // 单项备注
}

// 检验单
export interface LabReport extends ReportBase {
    type: ReportType.lab; // 检验单标记
    sample?: string; // 表头标本类型
    sampleNo?: string; // 标本编号
    sampleState?: string; // 标本状态
    collectedAt?: string; // 标本采集时间
    receivedAt?: string; // 标本接收时间
    testedAt?: string; // 实际检测时间
    tester?: string; // 检测人姓名
    items: LabResultItem[]; // 按原报告顺序列出结果
}

// 检查单
export interface ExaminationReport extends ReportBase {
    type: ReportType.exam; // 检查单标记
    part?: string; // 检查部位
    examAt?: string; // 实际检查时间
    examiner?: string; // 检查执行人姓名
    resView: string; // 检查所见，可含多行
    resDiag?: string; // 诊断意见或检查结论
    resAdvice?: string; // 后续检查或复查建议
}

// 病历中的单项处方
export interface PrescriptionItem {
    name: string; // 药品名称
    specification?: string; // 药品规格，保留原单位和包装
    quantity?: string; // 开具数量，保留原单位（如有）
    dose?: string; // 每次用量，含单位
    frequency?: string; // 用药频次
    route?: string; // 给药途径
    duration?: string; // 用药疗程，含单位
}

// 病历
export interface MedicalRecord extends ReportBase {
    type: ReportType.record; // 病历标记
    patientNo?: string; // 医院的患者编号
    visitedAt?: string; // 就诊日期或时间，保留原精度
    physician?: string; // 病历签名医师姓名
    chiefComplaint: string; // 主诉
    presentIllness?: string; // 现病史
    pastMedicalHistory?: string; // 既往史
    drugAllergyHistory?: string; // 药物过敏史，保留原文
    physicalExamination?: string; // 体格检查
    auxiliaryExaminations?: string; // 辅助检查，保留原文
    diagnoses?: string[]; // 按原病历顺序列出诊断
    plan?: { // 处理意见
        examinations?: string; // 安排的检查
        labTests?: string; // 安排的检验
        prescriptions?: PrescriptionItem[]; // 按原病历顺序列出处方
        treatment?: string; // 诊疗
        instructions?: string; // 嘱托
    };
}

// 按 type 区分的报告类型
export type HealthReport = LabReport | ExaminationReport | MedicalRecord;
