export const medicalFileAccept = {
  'image/*': ['.avif', '.bmp', '.gif', '.heic', '.heif', '.jpeg', '.jpg', '.png', '.svg', '.tif', '.tiff', '.webp'],
  'application/pdf': ['.pdf'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
  'application/vnd.ms-excel': ['.xls'],
  'application/vnd.oasis.opendocument.spreadsheet': ['.ods'],
  'text/csv': ['.csv'],
  'text/tab-separated-values': ['.tsv'],
} satisfies Record<string, `.${string}`[]>

// 系统可能不给电子表格提供 MIME 类型，按扩展名识别并跳过 Office 锁文件。
export function supportsMedicalFile(file: File) {
  return file.type.startsWith('image/') || file.type === 'application/pdf'
    || (!file.name.startsWith('~$') && /\.(xlsx?|ods|csv|tsv)$/i.test(file.name))
}
