import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { lstat, mkdir, readFile, readdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { init, setConfig, writeRef } from 'isomorphic-git'
import {
  cloneRepository, createRepository, getRemoteBranch, getRepository, githubUrl, RepositoryFailure,
} from '../../../api-github'
import {
  cleanupResult, getBinding, hasConfiguredRepository, normalizeManagedDirectory, retryCleanup, validCheckout,
} from '../../../binding'
import { getHealthRepositoriesDirectory, isMissing } from '../../../utils/paths'
import { stopRepositorySync } from '../../../utils/repository-sync'
import { readBranch } from '../../../utils/repository-tree'
import { getGitHubSettings, saveGitHubSettings } from '../../../store/github'
import { writeAtomic } from '../../../store/repository'
import { wakeMedicalQueue } from '../../../medical/worker'
import { installSkills } from '../../../templates/install'
import type { GitHubRepository, RepositoryResult } from '../../../types'

export async function bindRepository(fullName: string, action: 'create' | 'download'): Promise<RepositoryResult> {
  const existing = await getBinding()
  if (existing) return { ok: true, action, repository: existing }
  if (hasConfiguredRepository()) return { ok: false, error: 'bindingRequiresDisconnect' }
  if (cleanupResult() && await retryCleanup()) return { ok: false, error: 'cleanupRequired', cleanup: cleanupResult() }

  let repository = getGitHubSettings().initializing
  if (repository && repository.fullName.toLowerCase() !== fullName.toLowerCase()) {
    return { ok: false, error: 'bindingRequiresDisconnect' }
  }
  if (!repository) {
    let remote = await getRepository(fullName)
    if (!remote && action === 'create') {
      remote = await createRepository(fullName)
      remote.branch = 'main'
    }
    if (!remote) return { ok: false, error: 'repoAccessDenied' }
    repository = { ...remote, id: randomUUID(), localProjectPath: join(getHealthRepositoriesDirectory(), 'health') }
    await saveGitHubSettings({ initializing: repository })
  }

  await initializeCheckout(repository)
  const initialFiles = action === 'create' && await initializeGitignore(repository) ? ['.gitignore'] : []
  try {
    await installSkills(repository, initialFiles)
  } catch {
    throw new RepositoryFailure('repoSkillFailed')
  }
  await saveGitHubSettings({
    binding: repository,
    initializing: null,
    repositoryUrl: `${githubUrl}${repository.fullName}`,
    localProjectPath: repository.localProjectPath,
  }).catch(async error => {
    await stopRepositorySync()
    throw error
  })
  wakeMedicalQueue(repository)
  return { ok: true, action, repository }
}

// Initialize local-only exclusions before the new repository's first sync.
async function initializeGitignore({ localProjectPath: dir, branch }: GitHubRepository) {
  if (await readBranch(dir, branch)) return false
  const path = join(dir, '.gitignore')
  const contents = '/raw/\n/parse.json\n'
  const existing = await lstat(path).catch(error => {
    if (!isMissing(error)) throw error
  })
  if (existing) return existing.isFile() && await readFile(path, 'utf8') === contents
  await writeAtomic(path, contents, { mode: 0o644, temporaryDirectory: join(dir, '.git') })
  return true
}

async function initializeCheckout(repository: GitHubRepository) {
  const { localProjectPath: dir, fullName, branch, id } = repository
  const root = getHealthRepositoriesDirectory()
  if (dir !== join(root, 'health') || !/^[a-f0-9-]{36}$/.test(id)) throw new RepositoryFailure('repoInvalid')

  await mkdir(root, { recursive: true })
  if (!(await lstat(root)).isDirectory()) throw new RepositoryFailure('repoLocalError')
  try {
    await normalizeManagedDirectory(dir)
    if (await validCheckout(dir, fullName) === branch) return
    if ((await readdir(dir)).length) throw new RepositoryFailure('bindingRequiresDisconnect')
    await rm(dir, { recursive: true })
  } catch (error) {
    if (!isMissing(error)) throw error
  }

  const temporary = join(root, `.health-${id}`)
  await rm(temporary, { recursive: true, force: true })
  try {
    await mkdir(temporary)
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
    await rm(temporary, { recursive: true, force: true })
  }
}
