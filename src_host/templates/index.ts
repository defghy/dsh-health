import { cp } from 'node:fs/promises'
import { join } from 'node:path'

export const healthParseFilesPath = '.agents/skills/health-parse-files'

export function copyHealthParseFiles(projectPath: string) {
  // Host 代码打包为插件根目录下的 index.js，模板随包分发。
  const source = new URL('./src_host/templates/health-parse-files/', import.meta.url)
  return cp(source, join(projectPath, healthParseFilesPath), { recursive: true })
}
