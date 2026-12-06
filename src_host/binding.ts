import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { lstat, realpath, rm } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { currentBranch, getConfig } from 'isomorphic-git'
import { fixedRepositoryName, githubUrl, isFullName, verifyPat } from './api-github'
import { getCtx } from './global'
import { withRepositoryLock } from './operations'
import { resumePatientWrite } from './patients'
import { getHealthRepositoriesDirectory, isMissing } from './paths'
import { repositorySync, stopRepositorySync } from './repository-sync'
import { getGitHubSettings, loadGitHubSettings, saveGitHubSettings } from './store/github'
import type { CleanupResult, GitHubRepository, GitHubUser } from './types'

let user: GitHubUser | null = null
export const getVerifiedUser = () => user

export async function checkAuthorization(pat?: string) {
  if (pat === undefined) await loadGitHubSettings()
  const result = await verifyPat(pat)
  if (result.ok === false) {
    if (pat === undefined && result.error === 'invalidPat') {
      user = null
      await stopRepositorySync()
      return { ok: true as const, login: null, user: null, canDisconnect: hasConfiguredRepository() || !!getGitHubSettings().initializing || !!getGitHubSettings().pat, cleanup: cleanupResult() }
    }
    return result
  }

  if (pat !== undefined) {
    const owner = configuredFullName()?.split('/')[0]
    if (owner && owner.toLowerCase() !== result.login.toLowerCase()) {
      return { ok: false as const, error: 'bindingRequiresDisconnect' as const }
    }
    await saveGitHubSettings({ pat })
  }
  user = result.user
  return { ...result, cleanup: cleanupResult() }
}

function configuredFullName() {
  const { repositoryUrl, binding, initializing } = getGitHubSettings()
  if (binding) return binding.fullName
  if (initializing) return initializing.fullName
  return repositoryUrl?.startsWith(githubUrl) ? repositoryUrl.slice(githubUrl.length).replace(/\.git$/, '') : null
}

class InvalidRepositoryPath extends Error {}

export async function normalizeManagedDirectory(path: string) {
  const root = getHealthRepositoriesDirectory()
  if (!isAbsolute(path) || resolve(path) !== path || dirname(path) !== root) throw new InvalidRepositoryPath('Invalid Health repository path')
  if (!(await lstat(root)).isDirectory() || !(await lstat(path)).isDirectory()) throw new InvalidRepositoryPath('Invalid Health directory type')

  const canonical = await realpath(path)
  if (canonical !== join(await realpath(root), basename(path))) throw new InvalidRepositoryPath('Unexpected canonical Health path')
  return canonical
}

export async function validCheckout(path: string, fullName: string) {
  try {
    await normalizeManagedDirectory(path)
    if (!(await lstat(join(path, '.git'))).isDirectory()) return null
    const origin = await getConfig({ fs, dir: path, path: 'remote.origin.url' })
    if (typeof origin !== 'string' || origin.replace(/\.git$/, '').toLowerCase() !== `${githubUrl}${fullName}`.toLowerCase()) return null
    return await currentBranch({ fs, dir: path }) ?? null
  } catch (error) {
    if (isMissing(error) || error instanceof InvalidRepositoryPath) return null
    throw error
  }
}

export async function getBinding(): Promise<GitHubRepository | null> {
  if (!user) return null
  const { binding, localProjectPath, cleanup } = getGitHubSettings()
  if (cleanup) return null
  const expectedName = fixedRepositoryName(user.login)
  const configured = configuredFullName()
  if (!isFullName(configured) || configured.toLowerCase() !== expectedName.toLowerCase()) return null
  const path = binding?.localProjectPath ?? localProjectPath
  if (!path || resolve(path) !== join(getHealthRepositoriesDirectory(), 'health')) return null
  const branch = await validCheckout(path, expectedName)
  if (!branch || (binding && binding.branch !== branch)) return null
  if (binding) return binding

  const migrated = { id: randomUUID(), fullName: expectedName, localProjectPath: path, branch }
  await saveGitHubSettings({ binding: migrated })
  return migrated
}

export function hasConfiguredRepository() {
  const { binding, localProjectPath, repositoryUrl } = getGitHubSettings()
  return !!(binding || localProjectPath || repositoryUrl)
}

export function cleanupResult(): CleanupResult {
  const { cleanup } = getGitHubSettings()
  return cleanup ? { state: cleanup.state, path: cleanup.path } : null
}

export function matchesBinding(id: unknown) {
  // Older requests omit the ID. Current Clients scope a confirmation to the binding that was displayed.
  return id === undefined || id === (getGitHubSettings().binding?.id ?? null)
}

export async function disconnectBinding(removePat: boolean) {
  const { binding, localProjectPath, workspace, cleanup, pat, initializing } = getGitHubSettings()
  const path = binding?.localProjectPath ?? localProjectPath ?? initializing?.localProjectPath
  const owned = workspace && workspace.bindingId === binding?.id ? workspace : null
  await saveGitHubSettings({
    pat: removePat ? null : pat,
    repositoryUrl: null,
    localProjectPath: null,
    binding: null,
    initializing: null,
    workspace: null,
    selection: null,
    cleanup: cleanup ?? (path ? {
      path, workspace: owned, state: owned ? 'workspaceFailed' : 'directoryFailed',
    } : null),
  })
  if (removePat) user = null
  await stopRepositorySync()
  return retryCleanup()
}

export async function retryCleanup(): Promise<CleanupResult> {
  const { cleanup } = getGitHubSettings()
  if (!cleanup) return null
  const { path, workspace } = cleanup
  if (workspace) {
    try {
      const registry = getCtx().workspaceRegistry
      const id = workspace.id as Parameters<typeof registry.get>[0]
      const registered = registry.get(id)
      if (registered?.path === workspace.path) await registry.delete(id)
      await saveGitHubSettings({ cleanup: { path, workspace: null, state: 'directoryFailed' } })
    } catch {
      return cleanupResult()
    }
  }

  try {
    try {
      await normalizeManagedDirectory(path)
      await rm(path, { recursive: true, force: true, maxRetries: 3 })
    } catch (error) {
      if (!isMissing(error)) throw error
    }
    await saveGitHubSettings({ cleanup: null })
    return null
  } catch {
    return cleanupResult()
  }
}

export async function resumeBinding() {
  await withRepositoryLock(async () => {
    const result = await checkAuthorization()
    if (!result.ok || !result.user) return
    const binding = await getBinding()
    if (binding) {
      await repositorySync(binding)
      await resumePatientWrite(binding)
    }
  })
}

export function resetBinding() {
  user = null
  void stopRepositorySync()
}
