import { lstat, mkdir, readdir, readFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeAtomic } from '@host/store/repository'
import { isMissing } from '@host/utils/paths'

export const templateRoot = fileURLToPath(new URL('./src_host/templates/repo/', import.meta.url))
export const skillsDir = join(templateRoot, '.agents/skills')
export const healthType = join(templateRoot, 'types/health.ts')
export const toolsFile = join(templateRoot, 'scripts/tools.mts')

// 按模板中的相对路径安装类型、共用工具和所有技能文件，已存在的文件也交给同步队列检查。
export async function installSkills(projectPath: string) {
  const entries = await readdir(skillsDir, { recursive: true, withFileTypes: true })
  const files = [healthType, toolsFile, ...entries.filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name))]
  const paths: string[] = []
  for (const source of files) {
    const path = relative(templateRoot, source).split(sep).join('/')
    await installFile(projectPath, path, source)
    paths.push(path)
  }
  return paths
}

// 逐级检查目标目录，只替换内容或权限需要更新的普通文件。
async function installFile(projectPath: string, relative: string, source: string) {
  let parent = projectPath
  for (const name of relative.split('/').slice(0, -1)) {
    parent = join(parent, name)
    try {
      await mkdir(parent)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    if (!(await lstat(parent)).isDirectory()) throw new Error('Invalid skill directory')
  }

  const target = join(projectPath, relative)
  const contents = await readFile(source, 'utf8')
  const previous = await lstat(target).catch(error => {
    if (!isMissing(error)) throw error
  })
  if (previous && !previous.isFile()) throw new Error('Invalid skill file')
  if (!previous || (previous.mode & 0o100) || await readFile(target, 'utf8') !== contents) {
    await writeAtomic(target, contents, { mode: 0o644 })
  }
}
