import { cp, lstat, mkdir } from 'node:fs/promises'
import { join } from 'node:path'

export const healthParseFilesPath = '.agents/skills/health-parse-files'

export async function copyHealthParseFiles(projectPath: string) {
  let destination = projectPath
  for (const name of healthParseFilesPath.split('/')) {
    destination = join(destination, name)
    try {
      await mkdir(destination)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    // 下载的仓库可能包含符号链接，模板必须写在仓库内。
    if (!(await lstat(destination)).isDirectory()) throw new Error('Invalid skill directory')
  }

  // Host 代码打包为插件根目录下的 index.js，模板随包分发。
  const source = new URL('./src_host/templates/health-parse-files/', import.meta.url)
  await cp(source, destination, { recursive: true, force: false })
}
