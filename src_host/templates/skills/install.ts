import { lstat, mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { writeAtomic } from '@host/store/repository'
import { isMissing } from '@host/utils/paths'

const templateDirectory = '.agents/skills/health-parse-files'
const sourceDirectory = './src_host/templates/skills/health-parse-files'
const files = {
  'scripts/update_health.mjs': `${sourceDirectory}/scripts/update_health.mjs`,
  'references/health.ts': './src_host/templates/types/health.ts',
  'SKILL.md': `${sourceDirectory}/SKILL.md`,
}

export async function installSkills(projectPath: string) {
  const paths: string[] = []
  for (const [file, source] of Object.entries(files)) {
    const path = `${templateDirectory}/${file}`
    await installFile(projectPath, path, source)
    paths.push(path)
  }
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
