import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { lstat, mkdir, readdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { init, setConfig, writeRef } from 'isomorphic-git'
import {
  cloneRepository, createRepository, fixedRepositoryName, getRemoteBranch, getRepository, githubUrl, RepositoryFailure, sync,
} from '../../api-github'
import {
  cleanupResult, disconnectBinding, getBinding, getVerifiedUser, hasConfiguredRepository, matchesBinding, normalizeManagedDirectory,
  retryCleanup, validCheckout,
} from '../../binding'
import { withRepositoryLock } from '../../operations'
import { getHealthRepositoriesDirectory, isMissing } from '../../paths'
import { stopRepositorySync } from '../../repository-sync'
import { getGitHubSettings, saveGitHubSettings } from '../../store/github'
import { installHealthParseFiles } from '../../templates'
import type { GitHubRepository, RepositoryRequest, RepositoryResult } from '../../types'
import { parseActionRequest } from '../utils'

export async function handleRepository(request: Request) {
  const payload = await parseActionRequest<RepositoryRequest>(request)
  const result = await withRepositoryLock(async (): Promise<RepositoryResult> => {
    try {
      if (payload?.action === 'retryCleanup') return { ok: true, action: 'retryCleanup', cleanup: await retryCleanup() }

      const user = getVerifiedUser()
      if (!user) return { ok: false, error: 'invalidPat' }
      const fullName = fixedRepositoryName(user.login)
      switch (payload?.action) {
        case 'status': {
          const repository = await getBinding()
          return {
            ok: true, action: 'status', repository, disconnectBindingId: getGitHubSettings().binding?.id ?? null,
            needsDisconnect: !repository && hasConfiguredRepository(), cleanup: cleanupResult(),
          }
        }
        case 'find':
          return { ok: true, action: 'find', fullName, available: !!await getRepository(fullName) }
        case 'disconnect':
          if (!matchesBinding(payload.bindingId)) return { ok: false, error: 'bindingChanged' }
          return { ok: true, action: 'disconnect', cleanup: await disconnectBinding(false) }
        case 'download':
          if (typeof payload.fullName !== 'string' || payload.fullName.toLowerCase() !== fullName.toLowerCase()) {
            return { ok: false, error: 'repoInvalid' }
          }
          return await bindRepository(fullName, 'download')
        case 'create':
          if (payload.fullName !== undefined && (typeof payload.fullName !== 'string' || payload.fullName.toLowerCase() !== fullName.toLowerCase())) {
            return { ok: false, error: 'repoInvalid' }
          }
          return await bindRepository(fullName, 'create')
        default:
          return { ok: false, error: 'repoInvalid' }
      }
    } catch (error) {
      return { ok: false, error: error instanceof RepositoryFailure ? error.error : 'repoLocalError' }
    }
  })
  return Response.json(result)
}

async function bindRepository(fullName: string, action: 'create' | 'download'): Promise<RepositoryResult> {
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
  try {
    await installHealthParseFiles(repository.localProjectPath, path => sync(repository, { [path]: 'file' }))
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
  return { ok: true, action, repository }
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
