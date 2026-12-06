import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

/** 解析 DSH 数据目录的绝对路径，默认使用 `~/.dsh`。 */
function getDataDirectory() {
  const home = process.env.DSH_HOME
  if (!home?.trim()) return join(homedir(), '.dsh')
  if (home === '~') return homedir()
  if (home.startsWith('~/') || home.startsWith('~\\')) return join(homedir(), home.slice(2))
  return resolve(home)
}

export function getHealthRepositoriesDirectory() {
  return join(getDataDirectory(), 'health_repo')
}

export function isMissing(error: unknown) {
  return (error as NodeJS.ErrnoException)?.code === 'ENOENT'
}
