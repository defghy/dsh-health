import { link, lstat, mkdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { isMissing } from '../utils/paths'
import { repositoryStatePath, writeAtomic } from '../store/repository'

const templateDirectory = '.agents/skills/health-parse-files'
const templatePath = `${templateDirectory}/SKILL.md`

export async function installHealthParseFiles(projectPath: string, schedule: (path: string) => Promise<void>) {
  let destination = projectPath
  for (const name of templateDirectory.split('/')) {
    destination = join(destination, name)
    try {
      await mkdir(destination)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
    if (!(await lstat(destination)).isDirectory()) throw new Error('Invalid skill directory')
  }

  const target = join(projectPath, templatePath)
  const staged = await repositoryStatePath(projectPath, 'skill-install')
  try {
    if (!(await lstat(staged)).isFile()) throw new Error('Invalid template state')
  } catch (error) {
    if (!isMissing(error)) throw error
    try {
      // A downloaded or user-edited skill stays in place.
      await lstat(target)
      return
    } catch (error) {
      if (!isMissing(error)) throw error
    }
    const source = new URL('./src_host/templates/health-parse-files/SKILL.md', import.meta.url)
    await writeAtomic(staged, await readFile(source, 'utf8'), { mode: 0o644 })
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
  await schedule(templatePath)
  await rm(staged)
}
