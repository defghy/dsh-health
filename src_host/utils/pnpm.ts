import { execFile, type ExecFileException } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { RepositoryFailure } from '@host/api-github'
import { getDataDirectory } from './paths'

const exec = promisify(execFile)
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

// Windows 桌面端的 Node.js 和 pnpm 不一定在系统 PATH 中。
function getDesktopRuntime() {
  const resources = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  const roots = [join(getDataDirectory(), 'dsh-runtimes', 'dsh-primary-runtime')]
  if (resources) roots.unshift(join(resources, 'runtime', 'primary-runtime'))

  for (const root of roots) {
    const node = join(root, 'dependencies', 'node', 'bin', 'node.exe')
    const pnpm = join(root, 'dependencies', 'pnpm', 'bin', 'pnpm.mjs')
    if (existsSync(node) && existsSync(pnpm)) return { node, pnpm }
  }
}

// 安装健康仓库依赖，保留 pnpm 的错误详情。
export async function installDependencies(cwd: string) {
  const registry = await getRegistry()
  const args = ['install', '--ignore-scripts', '--ignore-pnpmfile', '--ignore-workspace', '--lockfile=false']
  if (registry) args.push(`--registry=${registry}`)
  const windows = process.platform === 'win32'
  const runtime = windows && getDesktopRuntime()
  try {
    if (runtime) await exec(runtime.node, [runtime.pnpm, ...args], { cwd })
    else await exec('pnpm', args, { cwd, shell: windows })
  } catch (error) {
    // pnpm 的错误可能只写入 stdout，execFile 的 message 则已包含 stderr。
    const { code, signal, cmd, message, stdout, stderr } = error as ExecFileException
    const detail = [
      `cwd: ${cwd}`,
      code != null && `code: ${code}`,
      signal && `signal: ${signal}`,
      cmd && stderr ? cmd : message,
      stderr?.trim(),
      stdout?.trim().slice(-3000),
    ].filter(Boolean).join('\n')
    console.warn('[dsh-health] pnpm install failed', detail)
    throw new RepositoryFailure('repoInstallFailed', detail, error)
  }
}
