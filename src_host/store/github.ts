import type { CredentialKey, CredentialRecord } from '@deepseek-ai/dsh-credentials'
import { getCtx } from '@host/global'
import type { CleanupResult, GitHubRepository } from '@host/types'

interface OwnedWorkspace {
  id: string
  bindingId: string
  path: string
  pendingTitle?: string
}

interface Cleanup {
  path: string
  bindingId?: string
  workspace: OwnedWorkspace | null
  state: NonNullable<CleanupResult>['state']
}

interface GitHubSettings {
  repositoryUrl: string | null
  localProjectPath: string | null
  pat: string | null
  binding: GitHubRepository | null
  initializing: { fullName: string; branch: string; localProjectPath: string; id: string } | null
  workspace: OwnedWorkspace | null
  selection: { bindingId: string; key: string } | null
  cleanup: Cleanup | null
}

const credentialKey = 'dsh-health/github' as CredentialKey
let githubSettings = readSettings(undefined)

function readSettings(record: CredentialRecord | undefined): GitHubSettings {
  const payload = (record?.kind === 'grant' ? record.payload : undefined) as Partial<GitHubSettings> | undefined
  return {
    repositoryUrl: typeof payload?.repositoryUrl === 'string' ? payload.repositoryUrl : null,
    localProjectPath: typeof payload?.localProjectPath === 'string' ? payload.localProjectPath : null,
    pat: typeof payload?.pat === 'string' ? payload.pat : null,
    binding: payload?.binding ?? null,
    initializing: payload?.initializing ?? null,
    workspace: payload?.workspace ?? null,
    selection: payload?.selection ?? null,
    cleanup: payload?.cleanup ?? null,
  }
}

export function getGitHubSettings(): Readonly<GitHubSettings> {
  return githubSettings
}

export async function loadGitHubSettings() {
  const record = await getCtx().credentials.readRecord(credentialKey)
  githubSettings = readSettings(record)
}

export async function saveGitHubSettings(changes: Partial<GitHubSettings>) {
  const saved = await getCtx().credentials.modifyRecord(credentialKey, async record => ({
    kind: 'grant',
    payload: { ...readSettings(record), ...changes },
  }))
  githubSettings = readSettings(saved)
}

export function resetGitHubSettings() {
  githubSettings = readSettings(undefined)
}
