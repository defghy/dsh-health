import { lstat, mkdir, readdir, readFile, rm } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { writeAtomic } from '@host/store/repository'
import { installDependencies } from '@host/utils/pnpm'
import { isMissing } from '@host/utils/paths'

export const templateRoot = fileURLToPath(new URL('./src_host/templates/repo/', import.meta.url))
export const skillsDir = join(templateRoot, '.agents/skills')
export const healthType = join(templateRoot, 'types/health.ts')
export const toolsFile = join(templateRoot, 'scripts/tools.mts')

// 更新技能及其依赖清单，启动时仅在清单内容变化后安装依赖。
export async function installSkills(projectPath: string, forceInstall = false) {
  const entries = await readdir(skillsDir, { recursive: true, withFileTypes: true })
  const files = [healthType, toolsFile, ...entries.filter(entry => entry.isFile()).map(entry => join(entry.parentPath, entry.name))]
  for (const source of files) {
    const path = relative(templateRoot, source).split(sep).join('/')
    await installFile(projectPath, path, source)
  }
  const change = await installFile(projectPath, 'package.json', join(templateRoot, 'package.json'))
  if (!change && !forceInstall) return

  try {
    await installDependencies(projectPath)
  } catch (error) {
    // 启动时恢复原清单，下次启动重试。绑定时始终会安装依赖。
    if (change && !forceInstall) {
      if (change.before === undefined) await rm(change.target, { force: true })
      else await writeAtomic(change.target, change.before, { mode: 0o644 })
    }
    throw error
  }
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
  const before = previous ? await readFile(target, 'utf8') : undefined
  if (!previous || before !== contents || (previous.mode & 0o100)) {
    await writeAtomic(target, contents, { mode: 0o644 })
    if (before !== contents) return { target, before }
  }
}
