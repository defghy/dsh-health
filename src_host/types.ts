export type AuthorizationRequest =
  | { action: 'status' }
  | { action: 'disconnect'; bindingId?: string | null }
  | { action: 'authorize'; pat: string }

export type AuthorizationError =
  | 'invalidPat'
  | 'githubDenied'
  | 'githubUnavailable'
  | 'storageUnavailable'
  | 'bindingRequiresDisconnect'
  | 'bindingChanged'

export interface GitHubUser {
  readonly login: string
  readonly id: number | null
  readonly name: string | null
  readonly avatarUrl: string | null
}

export type CleanupResult =
  | { state: 'workspaceFailed' | 'directoryFailed'; path: string }
  | null

export type AuthorizationResult =
  | { ok: true; login: string | null; user: GitHubUser | null; canDisconnect?: boolean; cleanup?: CleanupResult }
  | { ok: false; error: AuthorizationError }

export interface GitHubRepository {
  id: string
  fullName: string
  localProjectPath: string
  branch: string
}

export type RepositoryRequest =
  | { action: 'status' | 'find' | 'retryCleanup' }
  | { action: 'disconnect'; bindingId?: string | null }
  | { action: 'download'; fullName: string }
  | { action: 'create'; fullName?: string }

export type RepositoryError =
  | 'invalidPat'
  | 'storageUnavailable'
  | 'repoCreateFailed'
  | 'repoDownloadFailed'
  | 'repoSkillFailed'
  | 'repoAccessDenied'
  | 'repoInvalid'
  | 'repoLocalError'
  | 'bindingRequiresDisconnect'
  | 'cleanupRequired'
  | 'bindingChanged'

export type RepositoryResult =
  | { ok: true; action: 'status'; repository: GitHubRepository | null; needsDisconnect: boolean; cleanup: CleanupResult }
  | { ok: true; action: 'find'; fullName: string; available: boolean }
  | { ok: true; action: 'create' | 'download'; repository: GitHubRepository }
  | { ok: true; action: 'disconnect' | 'retryCleanup'; cleanup: CleanupResult }
  | { ok: false; error: RepositoryError; cleanup?: CleanupResult }

export type WorkspaceRequest = { action: 'status' | 'create'; bindingId: string }

export type WorkspaceResult =
  | { ok: true; workspace: { id: string; title: string } | null }
  | { ok: false; error: 'workspaceReadFailed' | 'workspaceCreateFailed' | 'bindingChanged' }

export interface Patient {
  name: string
  key: string
}

export type PatientRequest =
  | { action: 'list' | 'current' }
  | { action: 'select'; key: string }
  | { action: 'add' | 'rename'; operationId: string; key: string; name: string }
  | { action: 'delete'; operationId: string; key: string }

export type PatientError =
  | 'bindingChanged'
  | 'patientReadFailed'
  | 'patientFileInvalid'
  | 'patientNameInvalid'
  | 'patientKeyInvalid'
  | 'patientKeyExists'
  | 'patientMissing'
  | 'patientPathInvalid'
  | 'patientConflict'
  | 'patientWriteFailed'
  | 'operationInvalid'

export type PatientResult =
  | { ok: true; bindingId: string; patients: Patient[]; current: Patient | null }
  | { ok: false; error: PatientError }

export type SyncStatus =
  | { state: 'idle' | 'pending' | 'running' }
  | { state: 'failed'; error: 'syncCommitFailed' | 'syncPushFailed' | 'syncConflict' | 'syncStorageFailed' }

export type SyncResult =
  | { ok: true; status: SyncStatus }
  | { ok: false; error: 'bindingChanged' | 'syncStorageFailed' }
