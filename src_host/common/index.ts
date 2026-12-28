// Node 和 Web 共用的工具，避免引入仅单端可用的依赖。

// 医疗资料上传支持的文件类型和校验规则
export { medicalFileAccept, supportsMedicalFile } from './file-types'

// 自述报告的日期时间格式（yyyy-MM-dd HH:mm）
export { formatDateTime, validTime } from '@host/templates/repo/scripts/tools.mts'
