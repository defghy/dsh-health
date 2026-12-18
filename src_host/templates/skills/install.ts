import { lstat, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { repositoryStatePath, writeAtomic } from '@host/store/repository'
import { isMissing } from '@host/utils/paths'

const files = [
  'types/health.ts',
  'skills/health-parse-files/scripts/update_health.mts',
  'skills/health-parse-files/scripts/utils.mts',
  'skills/health-parse-files/SKILL.md',
]

export async function installSkills(projectPath: string) {
  const paths: string[] = []
  for (const file of files) {
    const path = `.agents/${file}`
    await installFile(projectPath, path, `./src_host/templates/${file}`)
    paths.push(path)
  }
  // 归档脚本在独立仓库运行，插件依赖的本机路径不随仓库同步。
  const hostPath = await repositoryStatePath(projectPath, 'host.url')
  await writeAtomic(hostPath, import.meta.url)
  return paths
}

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
  const contents = await readFile(new URL(source, import.meta.url), 'utf8')
  const previous = await lstat(target).catch(error => {
    if (!isMissing(error)) throw error
  })
  if (previous && !previous.isFile()) throw new Error('Invalid skill file')
  if (!previous || (previous.mode & 0o100) || await readFile(target, 'utf8') !== contents) {
    await writeAtomic(target, contents, { mode: 0o644 })
  }
}
