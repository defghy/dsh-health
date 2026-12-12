import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { isMissing } from '@host/utils/paths'

export async function readLocalState<T>(path: string): Promise<T | undefined> {
  try {
    if (!(await lstat(path)).isFile()) throw new Error('Invalid Health state file')
    return JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    if (isMissing(error)) return undefined
    throw error
  }
}

export async function writeAtomic(path: string, contents: string, options?: { temporaryDirectory?: string; mode?: number }) {
  const temporary = join(options?.temporaryDirectory ?? dirname(path), `.dsh-health-${randomUUID()}.tmp`)
  try {
    await writeFile(temporary, contents, { mode: options?.mode ?? 0o600, flag: 'wx' })
    await rename(temporary, path)
  } finally {
    await rm(temporary, { force: true })
  }
}

export async function repositoryStatePath(dir: string, file: string) {
  const git = join(dir, '.git')
  if (!(await lstat(dir)).isDirectory() || !(await lstat(git)).isDirectory()) throw new Error('Invalid Git directory')
  const state = join(git, 'dsh-health')
  try {
    await mkdir(state)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  if (!(await lstat(state)).isDirectory()) throw new Error('Invalid Health state directory')
  return join(state, file)
}
