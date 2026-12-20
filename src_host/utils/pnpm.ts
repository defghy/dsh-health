import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const registries = ['https://registry.npmjs.org/', 'https://registry.npmmirror.com/']

// 并发选择最先响应成功的源，全部失败时沿用 pnpm 配置。
async function getRegistry() {
  const signal = AbortSignal.timeout(1500)
  return Promise.any(registries.map(async registry => {
    const response = await fetch(`${registry}-/ping`, { signal, redirect: 'error' })
    if (!response.ok) throw new Error(`Registry ping failed: ${response.status}`)
    return registry
  })).catch(() => undefined)
}

export async function installDependencies(cwd: string) {
  const registry = await getRegistry()
  const args = ['install', '--ignore-scripts', '--ignore-pnpmfile', '--ignore-workspace', '--lockfile=false']
  if (registry) args.push(`--registry=${registry}`)
  await promisify(execFile)('pnpm', args, { cwd, shell: process.platform === 'win32' })
}
