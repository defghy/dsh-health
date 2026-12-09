import { link, lstat, mkdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { isMissing } from '../utils/paths'
import { repositoryStatePath, writeAtomic } from '../store/repository'

const templateDirectory = '.agents/skills/health-parse-files'
const templatePath = `${templateDirectory}/SKILL.md`
const sourceDirectory = './src_host/templates/health-parse-files'

async function exists(path: string) {
  try {
    return await lstat(path)
  } catch (error) {
    if (!isMissing(error)) throw error
  }
}

export async function installSkills(projectPath: string, schedule: (path: string) => Promise<void>) {
  const stagedSkill = await repositoryStatePath(projectPath, 'skill-install')
  if (!(await exists(stagedSkill)) && await exists(join(projectPath, templatePath))) return

  await installFile(projectPath, 'scripts/update_health.mjs', `${sourceDirectory}/scripts/update_health.mjs`,
    'skill-install-script', schedule)
  await installFile(projectPath, 'references/health.ts', './types/health.ts', 'skill-install-schema', schedule)
  await installFile(projectPath, 'SKILL.md', `${sourceDirectory}/SKILL.md`, 'skill-install', schedule)
}

async function installFile(projectPath: string, file: string, source: string, receipt: string, schedule: (path: string) => Promise<void>) {
  const relative = `${templateDirectory}/${file}`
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
  const staged = await repositoryStatePath(projectPath, receipt)
  const previous = await exists(staged)
  if (previous && !previous.isFile()) throw new Error('Invalid template state')
  if (!previous) {
    if (await exists(target)) return
    await writeAtomic(staged, await readFile(new URL(source, import.meta.url), 'utf8'), { mode: 0o644 })
  }

  try {
    await link(staged, target)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    const [installed, pending] = await Promise.all([lstat(target), lstat(staged)])
    if (installed.ino !== pending.ino || installed.dev !== pending.dev) {
      await rm(staged)
      return
    }
  }
  await schedule(relative)
  await rm(staged)
}
