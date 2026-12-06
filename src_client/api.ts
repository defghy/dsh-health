import type {
  AuthorizationRequest, AuthorizationResult, PatientRequest, PatientResult, RepositoryRequest, RepositoryResult,
  SyncResult, WorkspaceRequest, WorkspaceResult,
} from '../src_host/types'

async function postJson<TResult>(path: string, payload: unknown): Promise<TResult> {
  const response = await fetch(`api/dsh-health/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) throw new Error(`Health request failed (${response.status})`)
  return response.json()
}

export function reqGithubAuth(payload: AuthorizationRequest) {
  return postJson<AuthorizationResult>('github/auth', payload)
}

export function reqGithubRepository(payload: RepositoryRequest) {
  return postJson<RepositoryResult>('github/repo', payload)
}

export function reqWorkspace(payload: WorkspaceRequest) {
  return postJson<WorkspaceResult>('workspace', payload)
}

export function reqPatients(payload: PatientRequest, bindingId: string) {
  return postJson<PatientResult>('patients', { ...payload, bindingId })
}

export function reqSync(action: 'status' | 'retry', bindingId: string) {
  return postJson<SyncResult>('sync', { action, bindingId })
}
