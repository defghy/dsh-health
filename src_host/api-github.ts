import { hostFailure } from '@host/utils/failure'
import fs from 'node:fs'
import { clone as gitClone, Errors, fastForward, listServerRefs, push as gitPush, resolveRef } from 'isomorphic-git'
import gitHttp from 'isomorphic-git/http/node'
import { REPO_BRANCH } from './global'
import { getGitHubSettings } from './store/github'
import type { AuthorizationError, CheckoutOptions, GitHubUser, HostFailure, RepositoryAccessError, RepositoryError } from './types'

type GitHubFailure = HostFailure<AuthorizationError>
type GitHubRequestOptions = { method: 'GET'; signal?: AbortSignal } | { method: 'POST'; body: object; signal?: AbortSignal }

const patPattern = /^[A-Za-z0-9_]+$/
const githubApiOrigin = 'https://api.github.com'
export const githubUrl = 'https://github.com/'
const fullNamePattern = /^[a-z\d-]+\/(?!\.{1,2}$)[a-z\d_.-]{1,100}$/i

function failure(error: AuthorizationError): GitHubFailure {
  return { ok: false, error }
}

function requestGitHub(path: string, options: GitHubRequestOptions = { method: 'GET' }, pat = getGitHubSettings().pat) {
  const url = new URL(path, githubApiOrigin)
  if (url.origin !== githubApiOrigin) throw new Error('Unexpected GitHub API origin')
  const headers = {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${pat}`,
    'X-GitHub-Api-Version': '2026-03-10',
  }
  return fetch(url, {
    method: options.method,
    headers: options.method === 'POST' ? { ...headers, 'Content-Type': 'application/json' } : headers,
    body: options.method === 'POST' ? JSON.stringify(options.body) : undefined,
    redirect: 'error',
    signal: AbortSignal.any([AbortSignal.timeout(15_000), ...(options.signal ? [options.signal] : [])]),
  })
}

export async function verifyPat(candidate?: string): Promise<{ ok: true; login: string; user: GitHubUser } | GitHubFailure> {
  const pat = candidate ?? getGitHubSettings().pat
  if (!pat || !patPattern.test(pat)) return failure('invalidPat')

  try {
    const response = await requestGitHub('/user', undefined, candidate)

    if (!response.ok) {
      await response.body?.cancel()
      if (response.status === 401) return failure('invalidPat')
      if (response.status === 403 || response.status === 429) return failure('githubDenied')
      return failure('githubUnavailable')
    }

    const { login, id, name, avatar_url: avatarUrl }: Record<string, unknown> = await response.json()
    if (typeof login !== 'string' || !login) return failure('githubUnavailable')

    return {
      ok: true,
      login,
      user: {
        login,
        id: typeof id === 'number' ? id : null,
        name: typeof name === 'string' ? name : null,
        avatarUrl: typeof avatarUrl === 'string' ? avatarUrl : null,
      },
    }
  } catch (error) {
    return hostFailure('githubUnavailable', error)
  }
}

export class RepositoryFailure extends Error {
  constructor(readonly error: RepositoryError, readonly detail?: string, cause?: unknown) {
    super(error, { cause })
  }
}

export class SyncConflict extends Error {}

export function isFullName(fullName: unknown): fullName is string {
  return typeof fullName === 'string' && fullNamePattern.test(fullName)
}

export function fixedRepositoryName(login: string) {
  const fullName = `${login}/health`
  if (!isFullName(fullName)) throw new RepositoryFailure('repoInvalid')
  return fullName
}

function accessError(status: number): RepositoryAccessError | undefined {
  if (status === 401) return 'invalidPat'
  if (status === 403 || status === 404) return 'repoAccessDenied'
  if (status === 429) return 'githubRateLimited'
}

// 等 isomorphic-git 完成首次 401 认证协商后，只处理最终失败。
export function gitAccessError(error: unknown): RepositoryAccessError | undefined {
  if (error instanceof Errors.HttpError) return accessError(error.data.statusCode)
  if (error instanceof RepositoryFailure) {
    const code = error.error
    if (code === 'invalidPat' || code === 'repoAccessDenied' || code === 'githubRateLimited') return code
  }
}

async function requestRepository(path: string, failure: RepositoryError, options?: GitHubRequestOptions) {
  try {
    const response = await requestGitHub(path, options)
    if (response.ok || response.status === 404) return response
    await response.body?.cancel()
    throw new RepositoryFailure(accessError(response.status) ?? failure)
  } catch (error) {
    if (error instanceof RepositoryFailure) throw error
    throw new RepositoryFailure(failure, undefined, error)
  }
}

async function parseRepository(response: Response, expectedName: string, failure: RepositoryError) {
  const data = await response.json().catch(error => {
    throw new RepositoryFailure(failure, undefined, error)
  })
  if (!response.ok || !isFullName(data?.full_name) || data.full_name.toLowerCase() !== expectedName.toLowerCase()) {
    throw new RepositoryFailure(failure)
  }
  return { fullName: expectedName, branch: REPO_BRANCH }
}

export async function createRepository(fullName: string) {
  const response = await requestRepository('/user/repos', 'repoCreateFailed', {
    method: 'POST',
    body: { name: 'health', private: true },
  })
  return parseRepository(response, fullName, 'repoCreateFailed')
}

export async function getRepository(fullName: string) {
  if (!isFullName(fullName)) throw new RepositoryFailure('repoInvalid')
  const response = await requestRepository(`/repos/${fullName}`, 'repoDownloadFailed')
  if (response.status === 404) {
    await response.body?.cancel()
    return null
  }
  return parseRepository(response, fullName, 'repoDownloadFailed')
}

function gitTransport(cancellation?: AbortSignal) {
  const { pat } = getGitHubSettings()
  const timeout = AbortSignal.timeout(60_000)
  const signal = cancellation ? AbortSignal.any([timeout, cancellation]) : timeout
  return {
    http: {
      request: (request: Parameters<typeof gitHttp.request>[0]) => gitHttp.request({
        ...request,
        signal,
        fetchOptions: { ...request.fetchOptions, timeout: 5_000, followRedirects: false },
      }),
    },
    onAuth: () => ({ username: 'x-access-token', password: pat }),
  }
}

export async function readBranch(dir: string, branch: string) {
  try {
    return await resolveRef({ fs, dir, ref: `refs/heads/${branch}` })
  } catch (error) {
    if ((error as { code?: string }).code === 'NotFoundError') return null
    throw error
  }
}

export async function getRemoteBranchHead(fullName: string, branch: string, signal?: AbortSignal) {
  const refs = await listServerRefs({
    ...gitTransport(signal), url: `${githubUrl}${fullName}.git`, protocolVersion: 1,
  })
  return refs.find(ref => ref.ref === `refs/heads/${branch}`)?.oid ?? null
}

export async function pullRepository(fullName: string, dir: string, branch: string, signal: AbortSignal) {
  try {
    await fastForward({
      fs, dir, ...gitTransport(signal), url: `${githubUrl}${fullName}.git`,
      remote: 'origin', ref: branch, singleBranch: true,
    })
  } catch (error) {
    if (error instanceof Errors.FastForwardError || error instanceof Errors.MergeNotSupportedError) {
      throw new SyncConflict('Remote branch diverged')
    }
    throw error
  }
}

export async function remoteContains(fullName: string, candidate: string, tip: string, signal: AbortSignal) {
  if (candidate === tip) return true
  const response = await requestRepository(`/repos/${fullName}/compare/${candidate}...${tip}`, 'repoDownloadFailed', { method: 'GET', signal })
  if (response.status === 404) {
    await response.body?.cancel()
    return false
  }
  const { status } = await response.json()
  return status === 'ahead' || status === 'identical'
}

// 浅克隆项目，切换阶段和阶段完成时立即输出进度。
export async function cloneRepository(options: CheckoutOptions) {
  const { fullName, localProjectPath, branch, onProgress } = options
  const prefix = '[dsh-health] git clone'
  let lastPhase = ''
  let lastLoaded = -1
  let lastLog = 0
  function log(message: string, percent?: number) {
    console.info(prefix, message)
    onProgress?.({ message, percent })
  }
  log('Connecting to GitHub...')
  try {
    await gitClone({
      fs,
      ...gitTransport(),
      dir: localProjectPath,
      url: `${githubUrl}${fullName}.git`,
      ref: branch,
      depth: 1,
      singleBranch: true,
      noTags: true,
      onProgress({ phase, loaded, total }) {
        const now = Date.now()
        if (phase === lastPhase) {
          if (loaded === lastLoaded || (loaded !== total && now - lastLog < 1000)) return
        }
        lastPhase = phase
        lastLoaded = loaded
        lastLog = now
        const percent = total ? Math.floor(loaded / total * 100) : undefined
        log(total ? `${phase} ${percent}% (${loaded}/${total})` : `${phase} ${loaded}`, percent)
      },
    })
    log('Clone complete. Setting up repository...')
  } catch (error) {
    console.warn(prefix, 'Failed')
    throw new RepositoryFailure(gitAccessError(error) ?? 'repoDownloadFailed', undefined, error)
  }
}

export async function pushRepository(fullName: string, localProjectPath: string, branch: string, ref: string, signal: AbortSignal, expectedTip: string | null) {
  const branchRef = `refs/heads/${branch}`
  let moved = false
  const result = await gitPush({
    fs,
    ...gitTransport(signal),
    dir: localProjectPath,
    url: `${githubUrl}${fullName}.git`,
    remote: 'origin',
    ref,
    remoteRef: branchRef,
    signal,
    onPrePush: ({ remoteRef }) => {
      moved = remoteRef.oid !== (expectedTip ?? '0'.repeat(40))
      return !moved
    },
  }).catch(error => {
    if (moved) throw new SyncConflict('Remote branch moved')
    throw error
  })
  if (!result.ok || !result.refs?.[branchRef]?.ok) throw new Error('Git push failed')
}
