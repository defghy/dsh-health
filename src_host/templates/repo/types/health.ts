// 患者档案
export class Patient {
    name: string; // 真实姓名，用于报告核对
    key: string; // 英文标识，用作主键和目录名
}

// 报告共有字段，时间保留原精度
interface ReportBase {
    name: string; // 报告项目名
    date?: string; // 归档日期（YYYY-MM-DD）
    reportNo?: string; // 报告编号（处方单为处方编号）
    orderNo?: string; // 申请单号
    hospital?: string; // 医院名称

    patientKey?: Patient['key']; // 关联患者档案
    patientName?: Patient['name']; // 报告上的患者姓名
    patientNo?: string; // 医院的患者编号或 ID 号
    sex?: string; // 性别
    age?: string; // 年龄，含单位
    visit?: string; // 就诊类型
    recordNo?: string; // 病历号
    outpatientNo?: string; // 门诊号
    inpatientNo?: string; // 住院号
    ward?: string; // 住院病区
    bedNo?: string; // 床号

    orderDept?: string; // 开单科室
    orderDr?: string; // 开单或开方医师姓名
    dept?: string; // 执行或就诊科室
    reporter?: string; // 报告人姓名
    reviewer?: string; // 审核人姓名
    orderDiag?: string; // 开单时的临床诊断
    urgent?: boolean; // 是否加急
    method?: string; // 报告共用方法

    orderedAt?: string; // 开单或开方时间
    reportedAt?: string; // 报告时间
    reviewedAt?: string; // 审核时间
    publishedAt?: string; // 发布时间
    notes?: string; // 报告备注
    files?: string[]; // 原报告文件路径
}

export const ReportType = {
    lab: 'lab',
    exam: 'exam',
    record: 'record',
    prescription: 'prescription', // 处方
    self: 'self', // 症状自述
    diet: 'diet', // 饮食
} as const
export type ReportType = (typeof ReportType)[keyof typeof ReportType]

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
    type: typeof ReportType.lab; // 检验单标记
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
    type: typeof ReportType.exam; // 检查单标记
    part?: string; // 检查部位
    examAt?: string; // 实际检查时间
    examiner?: string; // 检查执行人姓名
    resView: string; // 检查所见，可含多行
    resDiag?: string; // 诊断意见或检查结论
    resAdvice?: string; // 后续检查或复查建议
}

// 病历和处方单共用的药品条目
export interface PrescriptionItem {
    name: string; // 药品名称
    spec?: string; // 药品规格，保留原单位和包装
    qty?: string; // 开具数量，保留原单位（如有）
    dose?: string; // 每次用量，含单位
    freq?: string; // 用药频次
    route?: string; // 给药途径
    duration?: string; // 用药疗程，含单位
    usage?: string; // 详细用法原文
    notes?: string; // 单项药品备注
}

// 病历
export interface MedicalRecord extends ReportBase {
    type: typeof ReportType.record; // 病历标记
    visitedAt?: string; // 就诊日期或时间，保留原精度
    signDr?: string; // 病历签名医师姓名
    complaint: string; // 主诉
    presentHx?: string; // 现病史
    pastHx?: string; // 既往史
    drugAllergy?: string; // 药物过敏史，保留原文
    physicalExam?: string; // 体格检查
    auxExam?: string; // 辅助检查，保留原文
    diags?: string[]; // 按原病历顺序列出诊断
    plan?: { // 处理意见
        exams?: string; // 安排的检查
        labs?: string; // 安排的检验
        meds?: PrescriptionItem[]; // 按原病历顺序列出处方
        treatment?: string; // 诊疗
        advice?: string; // 嘱托
    };
}

// 处方单
export interface PrescriptionReport extends ReportBase {
    type: typeof ReportType.prescription; // 处方单标记
    category?: string; // 处方类别，如普通
    copyType?: string; // 联别标记，如底方
    orgCode?: string; // 定点医疗机构编码
    pickupCode?: string; // 取药报到条码下方的编号
    payType?: string; // 费别
    allergyTest?: string; // 过敏试验栏原文
    pharmacy?: string; // 发药药房
    dispenser?: string; // 核对/发药签章姓名
    refAmount?: string; // 参考金额原文，保留小数精度和币种单位
    rxAdvice?: string; // 药师提示原文，可含处方有效期
    items: PrescriptionItem[]; // 按处方单顺序列出药品
}

// 本地时间（YYYY-MM-DD HH:mm）
export type DateTime = `${number}-${number}-${number} ${number}:${number}`;

// 患者自述
export interface SelfReport {
    id: string; // UUID
    type: typeof ReportType.self;
    startTime: DateTime;
    endTime?: DateTime | null;
    createdAt: DateTime; // 首次保存时间
    content: string;
}

// 饮食
export interface DietReport {
    id: string; // UUID
    type: typeof ReportType.diet;
    time: DateTime;
    content: string;
    site?: string | null; // 在哪吃的
}

export type FileReport = LabReport | ExaminationReport | MedicalRecord | PrescriptionReport;
export type HealthReport = FileReport | SelfReport | DietReport;
