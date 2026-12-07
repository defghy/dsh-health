import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import type { CleanupResult, GitHubRepository, GitHubUser } from '../../src_host/types'
import { reqGithubAuth, reqGithubRepository } from '../api'

interface BindingState {
  user: GitHubUser | null
  repository: GitHubRepository | null
  repositoryChecked: boolean
  disconnectBindingId: string | null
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
  bindRepository: (action: 'create' | 'download') => Promise<void>
  disconnectPat: () => Promise<void>
  disconnectRepository: () => Promise<void>
  retryCleanup: () => Promise<void>
}

export class BindingRequestError extends Error {
  constructor(readonly messageKey: string) {
    super(messageKey)
  }
}

export function bindingErrorMessage(error: unknown) {
  return error instanceof BindingRequestError ? error.messageKey : 'connectionError'
}

async function readRepository(user: GitHubUser): Promise<BindingState> {
  const result = await reqGithubRepository({ action: 'status' })
  if (result.ok === false) throw new BindingRequestError(result.error)
  if (result.action !== 'status') throw new Error('Unexpected repository status')
  return {
    user, repository: result.repository, repositoryChecked: true,
    disconnectBindingId: result.disconnectBindingId, needsDisconnect: result.needsDisconnect, cleanup: result.cleanup,
  }
}

const bindingStore = createStore<BindingStore>()((set, get) => {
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
    const auth = await reqGithubAuth({ action: 'status' })
    if (auth.ok === false) throw new BindingRequestError(auth.error)
    if (auth.user) return readRepository(auth.user)
    return {
      user: null, repository: null, repositoryChecked: true,
      disconnectBindingId: auth.disconnectBindingId, needsDisconnect: !!auth.canDisconnect, cleanup: auth.cleanup ?? null,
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
    const binding = get().binding
    return write(async save => {
      const bindingId = binding.disconnectBindingId
      const result = target === 'pat'
        ? await reqGithubAuth({ action: 'disconnect', bindingId })
        : await reqGithubRepository({ action: 'disconnect', bindingId })
      if (result.ok === false) throw new BindingRequestError(result.error)
      if ('action' in result && result.action !== 'disconnect') throw new Error('Unexpected disconnect result')
      save({
        user: target === 'pat' ? null : binding.user, repository: null, repositoryChecked: true,
        disconnectBindingId: null, needsDisconnect: false, cleanup: result.cleanup ?? null,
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
      const result = await reqGithubAuth({ action: 'authorize', pat })
      if (result.ok === false) throw new BindingRequestError(result.error)
      if (!result.user) throw new BindingRequestError('invalidPat')
      save({
        user: result.user, repository: null, repositoryChecked: false,
        disconnectBindingId: result.disconnectBindingId, needsDisconnect: false, cleanup: result.cleanup ?? null,
      })
    }),
    async findRepository() {
      const result = await reqGithubRepository({ action: 'find' })
      if (result.ok === false) throw new BindingRequestError(result.error)
      if (result.action !== 'find') throw new Error('Unexpected repository lookup')
      return result.available
    },
    bindRepository: action => write(async save => {
      const binding = get().binding
      if (!binding?.user) throw new BindingRequestError('invalidPat')
      const result = await reqGithubRepository({ action, fullName: `${binding.user.login}/health` })
      if (result.ok === false) {
        if (result.cleanup) save({ ...binding, cleanup: result.cleanup })
        throw new BindingRequestError(action === 'create' && result.error === 'repoAccessDenied' ? 'repoCreateAccessDenied' : result.error)
      }
      if (result.action !== action) throw new Error('Unexpected binding result')
      save({ ...binding, repository: result.repository, disconnectBindingId: result.repository.id, needsDisconnect: false, cleanup: null })
    }),
    disconnectPat: () => disconnect('pat'),
    disconnectRepository: () => disconnect('repository'),
    retryCleanup: () => write(async save => {
      const result = await reqGithubRepository({ action: 'retryCleanup' })
      if (result.ok === false) throw new BindingRequestError(result.error)
      if (result.action !== 'retryCleanup') throw new Error('Unexpected cleanup result')
      save({ ...get().binding, cleanup: result.cleanup })
    }),
  }
})

export function useGithub<T>(selector: (state: BindingStore) => T): T {
  return useStore(bindingStore, selector)
}
