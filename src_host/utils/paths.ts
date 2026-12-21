import { lstat, mkdir } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

/** 解析 DSH 数据目录的绝对路径，默认使用 `~/.dsh`。 */
export function getDataDirectory() {
  const home = process.env.DSH_HOME
  if (!home?.trim()) return join(homedir(), '.dsh')
  if (home === '~') return homedir()
  if (home.startsWith('~/') || home.startsWith('~\\')) return join(homedir(), home.slice(2))
  return resolve(home)
}

export function getHealthRepositoriesDirectory() {
  return join(getDataDirectory(), 'health_repo')
}

/** 定位仓库目录之外、按绑定隔离的 Host 解析队列。 */
export async function medicalQueuePath(bindingId: string, create = false) {
  if (!/^[a-f0-9-]{36}$/.test(bindingId)) throw new Error('Invalid Health binding ID')
  const root = join(getHealthRepositoriesDirectory(), '.state')
  const directory = join(root, bindingId)
  for (const path of [root, directory]) {
    if (create) await mkdir(path, { recursive: true, mode: 0o700 })
    if (!(await lstat(path)).isDirectory()) throw new Error('Invalid Health state directory')
  }
  return join(directory, 'parse.json')
}

export function isMissing(error: unknown) {
  return (error as NodeJS.ErrnoException)?.code === 'ENOENT'
}
