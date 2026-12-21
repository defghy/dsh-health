import type { ExecFileException } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { lstat, mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { init, setConfig, writeRef } from 'isomorphic-git'
import {
  cloneRepository, createRepository, getRepository, githubUrl, readBranch, RepositoryFailure,
} from '@host/api-github'
import { getBinding, hasConfiguredRepository, retryCleanup } from '@host/binding'
import { getHealthRepositoriesDirectory } from '@host/utils/paths'
import { installDependencies } from '@host/utils/pnpm'
import { repositorySync, stopRepositorySync } from '@host/utils/repository-sync'
import { getGitHubSettings, saveGitHubSettings } from '@host/store/github'
import { wakeMedicalQueue } from '@host/medical/worker'
import { copyRepositoryTemplate } from '@host/templates/copy-repo'
import { installSkills } from '@host/templates/install-skills'
import type { CheckoutOptions, DownloadPayload, RepositoryResult } from '@host/types'

// 查找或创建远端仓库，清理本地旧目录后完成绑定。
export async function bindRepository(fullName: string, payload: DownloadPayload | { action: 'create' }): Promise<RepositoryResult> {
  const { action } = payload
  const existing = await getBinding()
  if (existing) return { ok: true, action, repository: existing }
  if (hasConfiguredRepository()) return { ok: false, error: 'bindingRequiresDisconnect' }
  const pending = getGitHubSettings().initializing
  if (pending && pending.fullName.toLowerCase() !== fullName.toLowerCase()) {
    return { ok: false, error: 'bindingRequiresDisconnect' }
  }
  const existingRemote = await getRepository(fullName)
  const remote = existingRemote ?? (action === 'create' ? await createRepository(fullName) : null)
  if (!remote) return { ok: false, error: 'repoAccessDenied' }

  await stopRepositorySync()
  await retryCleanup()
  const root = getHealthRepositoriesDirectory()
  await mkdir(root, { recursive: true })
  if (!(await lstat(root)).isDirectory()) throw new RepositoryFailure('repoLocalError')
  await clearCheckoutDirectories(root)

  const now = new Date()
  const timestamp = [now.getFullYear() % 100, now.getMonth() + 1, now.getDate(), now.getHours(), now.getMinutes()]
    .map(value => String(value).padStart(2, '0')).join('')
  const repository = { ...remote, id: randomUUID(), localProjectPath: join(root, `health_${timestamp}`) }
  await saveGitHubSettings({ initializing: repository })

  await initializeCheckout(root, {
    ...repository,
    isNewRemote: !existingRemote,
    onProgress: action === 'download' ? payload.onProgress : undefined,
  })
  const templateFiles = await copyRepositoryTemplate(repository).catch(error => {
    throw new RepositoryFailure('repoLocalError', `copyRepositoryTemplate: ${error.message}`, error)
  })
  const skillFiles = await installSkills(repository.localProjectPath).catch(error => {
    throw new RepositoryFailure('repoSkillFailed', error.message, error)
  })
  await installDependencies(repository.localProjectPath).catch(error => {
    // pnpm 的错误可能只写入 stdout，execFile 的 message 则已包含 stderr。
    const { code, signal, cmd, message, stdout, stderr } = error as ExecFileException
    const detail = [
      `cwd: ${repository.localProjectPath}`,
      code != null && `code: ${code}`,
      signal && `signal: ${signal}`,
      cmd && stderr ? cmd : message,
      stderr?.trim(),
      stdout?.trim().slice(-3000),
    ].filter(Boolean).join('\n')
    console.warn('[dsh-health] pnpm install failed', detail)
    throw new RepositoryFailure('repoInstallFailed', detail, error)
  })
  const worker = await repositorySync(repository)
  await worker.enqueueChangedFiles([...templateFiles, ...skillFiles])
  await saveGitHubSettings({
    binding: repository,
    initializing: null,
    cleanup: null,
  }).catch(async error => {
    await stopRepositorySync()
    throw error
  })
  wakeMedicalQueue(repository)
  return { ok: true, action, repository }
}

async function clearCheckoutDirectories(root: string) {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  await Promise.allSettled(entries.filter(entry => entry.isDirectory())
    .map(entry => rm(join(root, entry.name), { recursive: true, force: true })))
}

// 在临时目录初始化 Git，完成后再发布到本地仓库路径。
async function initializeCheckout(root: string, checkout: CheckoutOptions & { isNewRemote: boolean }) {
  const { localProjectPath: dir, fullName, branch, isNewRemote } = checkout
  const temporary = await mkdtemp(join(root, '.health-'))
  try {
    const options = { fs, dir: temporary }
    if (isNewRemote) {
      await init({ ...options, defaultBranch: branch })
      await setConfig({ ...options, path: 'remote.origin.url', value: `${githubUrl}${fullName}.git` })
      await setConfig({ ...options, path: 'remote.origin.fetch', value: '+refs/heads/*:refs/remotes/origin/*' })
    } else {
      await cloneRepository({ ...checkout, localProjectPath: temporary })
    }
    // 空仓库 clone 后没有检出分支，只需在本地补齐 HEAD 和跟踪配置。
    if (isNewRemote || !await readBranch(temporary, branch)) {
      await writeRef({ ...options, ref: 'HEAD', value: `refs/heads/${branch}`, symbolic: true, force: true })
      await setConfig({ ...options, path: `branch.${branch}.remote`, value: 'origin' })
      await setConfig({ ...options, path: `branch.${branch}.merge`, value: `refs/heads/${branch}` })
    }
    await rename(temporary, dir)
  } finally {
    await rm(temporary, { recursive: true, force: true }).catch(() => undefined)
  }
}
