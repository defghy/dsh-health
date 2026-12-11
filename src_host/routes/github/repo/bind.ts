import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { lstat, mkdir, mkdtemp, readdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { init, setConfig, writeRef } from 'isomorphic-git'
import {
  cloneRepository, createRepository, getRemoteBranch, getRepository, githubUrl, RepositoryFailure,
} from '../../../api-github'
import { getBinding, hasConfiguredRepository, retryCleanup } from '../../../binding'
import { getHealthRepositoriesDirectory } from '../../../utils/paths'
import { repositorySync, stopRepositorySync } from '../../../utils/repository-sync'
import { getGitHubSettings, saveGitHubSettings } from '../../../store/github'
import { wakeMedicalQueue } from '../../../medical/worker'
import { copyRepositoryTemplate } from '../../../templates/copy-repo'
import { installSkills } from '../../../templates/skills/install'
import type { GitHubRepository, RepositoryResult } from '../../../types'

// 查找或创建远端仓库，清理本地旧目录后完成绑定。
export async function bindRepository(fullName: string, action: 'create' | 'download'): Promise<RepositoryResult> {
  const existing = await getBinding()
  if (existing) return { ok: true, action, repository: existing }
  if (hasConfiguredRepository()) return { ok: false, error: 'bindingRequiresDisconnect' }
  const pending = getGitHubSettings().initializing
  if (pending && pending.fullName.toLowerCase() !== fullName.toLowerCase()) {
    return { ok: false, error: 'bindingRequiresDisconnect' }
  }
  let remote = pending ?? await getRepository(fullName)
  if (!remote && action === 'create') {
    remote = await createRepository(fullName)
    remote.branch = 'main'
  }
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

  await initializeCheckout(root, repository)
  const templateFiles = await copyRepositoryTemplate(repository)
  const skillFiles = await installSkills(repository.localProjectPath).catch(error => {
    console.warn('[dsh-health] Skill installation failed', error)
    throw new RepositoryFailure('repoSkillFailed')
  })
  const worker = await repositorySync(repository)
  await worker.enqueueChangedFiles([...templateFiles, ...skillFiles])
  await saveGitHubSettings({
    binding: repository,
    initializing: null,
    cleanup: null,
    repositoryUrl: `${githubUrl}${repository.fullName}`,
    localProjectPath: repository.localProjectPath,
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
async function initializeCheckout(root: string, { localProjectPath: dir, fullName, branch }: GitHubRepository) {
  const temporary = await mkdtemp(join(root, '.health-'))
  try {
    const options = { fs, dir: temporary }
    let tip: string | null
    try {
      tip = await getRemoteBranch(fullName, branch)
    } catch {
      throw new RepositoryFailure('repoDownloadFailed')
    }
    if (tip) await cloneRepository(fullName, temporary, branch)
    else {
      await init({ ...options, defaultBranch: branch })
      await writeRef({ ...options, ref: 'HEAD', value: `refs/heads/${branch}`, symbolic: true, force: true })
      await setConfig({ ...options, path: 'remote.origin.url', value: `${githubUrl}${fullName}.git` })
      await setConfig({ ...options, path: 'remote.origin.fetch', value: '+refs/heads/*:refs/remotes/origin/*' })
      await setConfig({ ...options, path: `branch.${branch}.remote`, value: 'origin' })
      await setConfig({ ...options, path: `branch.${branch}.merge`, value: `refs/heads/${branch}` })
    }
    await rename(temporary, dir)
  } finally {
    await rm(temporary, { recursive: true, force: true }).catch(() => undefined)
  }
}
