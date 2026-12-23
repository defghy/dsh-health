import type { Patient, HealthReport } from '@host/templates/repo/types/health'

export type { Patient }
export type { HealthReport, LabReport, ExaminationReport, MedicalRecord, PrescriptionReport, PrescriptionItem, LabResultItem } from '@host/templates/repo/types/health'
export { ReportType } from '@host/templates/repo/types/health'

export type HostFailure<T extends string> = { ok: false; error: T; stack?: string }

export type ReportsResult =
  | { ok: true; bindingId: string; patientKey: string; reports: HealthReport[] }
  | HostFailure<'bindingChanged' | 'patientMissing' | 'reportsReadFailed'>

export type AuthorizationRequest =
  | { action: 'status' }
  | { action: 'disconnect' }
  | { action: 'authorize'; pat: string }

export type AuthorizationError =
  | 'invalidPat'
  | 'githubDenied'
  | 'githubUnavailable'
  | 'storageUnavailable'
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
  | { ok: true; login: string | null; user: GitHubUser | null; cleanup?: CleanupResult }
  | HostFailure<AuthorizationError>

export interface GitHubRepository {
  id: string
  fullName: string
  localProjectPath: string
  branch: string
}

export type DownloadProgress = { message: string; percent?: number }
export type ReportDownload = (progress: DownloadProgress) => void

export type DownloadPayload = { action: 'download'; fullName: string; onProgress?: ReportDownload }
export type CheckoutOptions = Pick<GitHubRepository, 'fullName' | 'localProjectPath' | 'branch'> & {
  onProgress?: ReportDownload
}

export type RepositoryRequest =
  | { action: 'status' | 'find' | 'retryCleanup' }
  | { action: 'disconnect' }
  | DownloadPayload
  | { action: 'create'; fullName?: string }

export type RepositoryAccessError = 'invalidPat' | 'repoAccessDenied' | 'githubRateLimited'

export type RepositoryError =
  | RepositoryAccessError
  | 'storageUnavailable'
  | 'repoCreateFailed'
  | 'repoDownloadFailed'
  | 'repoInstallFailed'
  | 'repoSkillFailed'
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
  | (HostFailure<RepositoryError> & { detail?: string })

export type WorkspaceRequest =
  | { action: 'status' | 'create'; bindingId?: string }
  | { action: 'delete'; bindingId?: string; workspaceId: string }

export interface WorkspaceRegistration {
  id: string
  title: string
  canDelete: boolean
}

export type WorkspaceResult =
  | { ok: true; workspace: WorkspaceRegistration | null }
  | HostFailure<'workspaceReadFailed' | 'workspaceCreateFailed' | 'workspaceDeleteFailed' | 'workspaceChanged' | 'bindingChanged'>

export type PatientRequest =
  | { action: 'list' | 'current' }
  | { action: 'select'; key: string }
  | { action: 'add'; operationId: string; key: string; name: string }
  | { action: 'rename'; operationId: string; key: string; name: string }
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
  | HostFailure<PatientError>

export type SyncStatus =
  | { state: 'idle' | 'pending' | 'running' }
  | { state: 'failed'; error: RepositoryAccessError | 'syncCommitFailed' | 'syncPushFailed' | 'syncConflict' | 'syncStorageFailed' }

export type SyncError = Extract<SyncStatus, { state: 'failed' }>['error']
export type PushSyncStatus =
  | { status: 'idle' }
  | { status: 'commit' }
  | { status: 'push' }
  | { status: 'error'; error: SyncError }

export const SYNC_STATUS_EVENT = '/push/github/syncStatus'

export interface PushEvents {
  [SYNC_STATUS_EVENT]: PushSyncStatus
}

type PullFailure = HostFailure<'bindingChanged' | 'repoDownloadFailed' | 'syncConflict' | RepositoryAccessError>
export type PullCheckResult = { ok: true; needsPull: boolean } | PullFailure
export type PullResult = { ok: true; updated: boolean } | PullFailure

export type SyncResult =
  | { ok: true }
  | HostFailure<'bindingChanged' | 'syncStorageFailed'>

export type MedicalFileState = 'queued' | 'parsing' | 'succeeded' | 'failed'
export type MedicalBatchState = 'starting' | 'running' | 'completed' | 'interrupted'

export interface MedicalFile {
  originalName: string
  savedName: string
  sequence: number
  state: MedicalFileState
  exifCreateDate?: string
  batchId?: string
}

export type MedicalError =
  | PatientError
  | 'medicalPatientRequired'
  | 'medicalFileInvalid'
  | 'medicalFileConflict'
  | 'medicalStatusFailed'
  | 'medicalUploadFailed'

type MedicalFailureResult = HostFailure<MedicalError>

export type MedicalStatusResult = MedicalFailureResult | {
  ok: true
  bindingId: string
  current: Patient | null
  counts: Record<MedicalFileState, number>
  batches: { id: string; sessionId: string; state: MedicalBatchState; count: number }[]
}

export type MedicalUploadResult = MedicalFailureResult | { ok: true; duplicate: boolean; state: MedicalFileState }

export type MedicalPreviewResult = MedicalFailureResult | {
  ok: true
  files: { name: string; index: number }[]
  duplicates: number
  failed: number
}

export type MedicalUploadBatchResult = MedicalFailureResult | {
  ok: true
  uploaded: number
  duplicates: number
  failed: number
}
