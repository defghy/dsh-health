const documentAccept: Record<string, `.${string}`[]> = {
  'text/plain': ['.txt'],
  'text/markdown': ['.md', '.markdown'],
  'application/json': ['.json'],
  'application/xml': ['.xml'],
  'application/yaml': ['.yaml', '.yml'],
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': ['.xlsx'],
  'application/vnd.ms-excel': ['.xls'],
  'application/vnd.oasis.opendocument.spreadsheet': ['.ods'],
  'text/csv': ['.csv'],
  'text/tab-separated-values': ['.tsv'],
}

const documentExtensions = new Set<string>(Object.values(documentAccept).flat())

export const medicalFileAccept = {
  'image/*': ['.avif', '.bmp', '.gif', '.heic', '.heif', '.jpeg', '.jpg', '.png', '.svg', '.tif', '.tiff', '.webp'],
  'application/pdf': ['.pdf'],
  ...documentAccept,
} satisfies Record<string, `.${string}`[]>

// 文档的 MIME 类型可能缺失，按扩展名识别并跳过 Office 锁文件。
export function supportsMedicalFile(file: File) {
  const extension = file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
  return file.type.startsWith('image/') || file.type === 'application/pdf'
    || (!file.name.startsWith('~$') && documentExtensions.has(extension))
}
