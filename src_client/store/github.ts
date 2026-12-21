import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import type { CleanupResult, GitHubRepository, GitHubUser, ReportDownload } from '@host/types'
import {
  reqAuthStatus, reqAuthorizePat, reqCreateRepo, reqDisconnectAuth, reqDisconnectRepo,
  reqDownloadRepo, reqFindRepo, reqRepoStatus, reqRetryRepoCleanup,
} from '@client/api'

interface BindingState {
  user: GitHubUser | null
  repository: GitHubRepository | null
  repositoryChecked: boolean
  needsDisconnect: boolean
  cleanup: CleanupResult
}

interface BindingStore {
  binding: BindingState | undefined
  initialize: () => Promise<BindingState>
  readBinding: () => Promise<BindingState>
  readRepositoryBinding: () => Promise<BindingState>
  authorizePat: (pat: string) => Promise<void>
  findRepository: () => Promise<boolean>
  bindRepository: (action: 'create' | 'download', report: ReportDownload) => Promise<void>
  disconnectPat: () => Promise<void>
  disconnectRepository: () => Promise<void>
  retryCleanup: () => Promise<void>
}

export class BindingRequestError extends Error {
  constructor(readonly messageKey: string, readonly detail?: string) {
    super(messageKey)
  }
}

export function bindingErrorMessage(error: unknown) {
  return error instanceof BindingRequestError ? error.messageKey : 'connectionError'
}

async function readRepository(user: GitHubUser): Promise<BindingState> {
  const result = await reqRepoStatus()
  if (result.ok === false) throw new BindingRequestError(result.error)
  if (result.action !== 'status') throw new Error('Unexpected repository status')
  return {
    user, repository: result.repository, repositoryChecked: true,
    needsDisconnect: result.needsDisconnect, cleanup: result.cleanup,
  }
}

export const bindingStore = createStore<BindingStore>()((set, get) => {
  let reading: { promise: Promise<BindingState>; started: boolean } | undefined
  let writing: Promise<void> | undefined
  let initialization = 0

  function refresh(load: () => Promise<BindingState>): Promise<BindingState> {
    const promise = Promise.resolve().then(async () => {
      await writing
      if (reading !== request) return reading?.promise ?? get().binding
      request.started = true
      try {
        const binding = await load()
        await writing
        // A later read or successful mutation owns the snapshot.
        if (reading !== request) return reading?.promise ?? get().binding
        set({ binding })
        return binding
      } catch (error) {
        await writing
        if (reading !== request) return reading?.promise ?? get().binding
        throw error
      }
    })
    const request = { promise, started: false }
    reading = request
    return promise
  }

  const readBinding = () => refresh(async () => {
    const auth = await reqAuthStatus()
    if (auth.ok === false) throw new BindingRequestError(auth.error)
    if (auth.user) return readRepository(auth.user)
    return {
      user: null, repository: null, repositoryChecked: true,
      needsDisconnect: false, cleanup: auth.cleanup ?? null,
    }
  })

  function write(operation: (save: (binding: BindingState) => void) => Promise<void>) {
    const startedIn = initialization
    const request = (writing ?? Promise.resolve()).then(() => operation(binding => {
      // Reopening waits for prior Host writes and reads their result during initialization.
      if (startedIn !== initialization) return
      if (reading?.started) reading = undefined
      set({ binding })
    }))
    const settled = request.catch(() => undefined).finally(() => {
      if (writing === settled) writing = undefined
    })
    writing = settled
    return request
  }

  function disconnect(target: 'pat' | 'repository') {
    return write(async save => {
      const result = target === 'pat'
        ? await reqDisconnectAuth()
        : await reqDisconnectRepo()
      if (result.ok === false) throw new BindingRequestError(result.error)
      if ('action' in result && result.action !== 'disconnect') throw new Error('Unexpected disconnect result')
      save({
        user: target === 'pat' ? null : get().binding?.user ?? null, repository: null, repositoryChecked: true,
        needsDisconnect: false, cleanup: result.cleanup ?? null,
      })
    })
  }

  return {
    binding: undefined,
    initialize() {
      initialization += 1
      set({ binding: undefined })
      return readBinding()
    },
    readBinding,
    readRepositoryBinding: () => refresh(() => {
      const { binding } = get()
      if (!binding?.user) throw new BindingRequestError('invalidPat')
      return readRepository(binding.user)
    }),
    authorizePat: pat => write(async save => {
      const result = await reqAuthorizePat(pat)
      if (result.ok === false) throw new BindingRequestError(result.error)
      if (!result.user) throw new BindingRequestError('invalidPat')
      save({
        user: result.user, repository: null, repositoryChecked: false,
        needsDisconnect: false, cleanup: result.cleanup ?? null,
      })
    }),
    async findRepository() {
      const result = await reqFindRepo()
      if (result.ok === false) throw new BindingRequestError(result.error)
      if (result.action !== 'find') throw new Error('Unexpected repository lookup')
      return result.available
    },
    bindRepository: (action, report) => write(async save => {
      const binding = get().binding
      if (!binding?.user) throw new BindingRequestError('invalidPat')
      const fullName = `${binding.user.login}/health`
      const result = await (action === 'create' ? reqCreateRepo(fullName) : reqDownloadRepo(fullName, report))
      if (result.ok === false) {
        const key = action === 'create' && result.error === 'repoAccessDenied' ? 'repoCreateAccessDenied' : result.error
        throw new BindingRequestError(key, result.detail)
      }
      if (result.action !== action) throw new Error('Unexpected binding result')
      save({ ...binding, repository: result.repository, needsDisconnect: false, cleanup: null })
    }),
    disconnectPat: () => disconnect('pat'),
    disconnectRepository: () => disconnect('repository'),
    retryCleanup: () => write(async save => {
      const result = await reqRetryRepoCleanup()
      if (result.ok === false) throw new BindingRequestError(result.error)
      if (result.action !== 'retryCleanup') throw new Error('Unexpected cleanup result')
      save({ ...get().binding, cleanup: result.cleanup })
    }),
  }
})

export function useGithub<T>(selector: (state: BindingStore) => T): T {
  return useStore(bindingStore, selector)
}
