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

/** 查询 GitHub 授权状态。 */
export function reqAuthStatus() {
  return postJson<AuthorizationResult>('github/auth', { action: 'status' } satisfies AuthorizationRequest)
}

/** 解除 GitHub 授权。 */
export function reqDisconnectAuth() {
  return postJson<AuthorizationResult>('github/auth', { action: 'disconnect' } satisfies AuthorizationRequest)
}

/** 使用 PAT 授权 GitHub。 */
export function reqAuthorizePat(pat: string) {
  return postJson<AuthorizationResult>('github/auth', { action: 'authorize', pat } satisfies AuthorizationRequest)
}

/** 查询仓库绑定状态。 */
export function reqRepoStatus() {
  return postJson<RepositoryResult>('github/repo', { action: 'status' } satisfies RepositoryRequest)
}

/** 查找健康仓库。 */
export function reqFindRepo() {
  return postJson<RepositoryResult>('github/repo', { action: 'find' } satisfies RepositoryRequest)
}

/** 重试仓库清理。 */
export function reqRetryRepoCleanup() {
  return postJson<RepositoryResult>('github/repo', { action: 'retryCleanup' } satisfies RepositoryRequest)
}

/** 解除仓库绑定。 */
export function reqDisconnectRepo() {
  return postJson<RepositoryResult>('github/repo', { action: 'disconnect' } satisfies RepositoryRequest)
}

/** 下载仓库。 */
export function reqDownloadRepo(fullName: string) {
  return postJson<RepositoryResult>('github/repo', { action: 'download', fullName } satisfies RepositoryRequest)
}

/** 创建仓库。 */
export function reqCreateRepo(fullName?: string) {
  return postJson<RepositoryResult>('github/repo', { action: 'create', fullName } satisfies RepositoryRequest)
}

/** 查询工作区注册状态。 */
export function reqWorkspaceStatus() {
  return postJson<WorkspaceResult>('workspace', { action: 'status' } satisfies WorkspaceRequest)
}

/** 注册工作区。 */
export function reqCreateWorkspace() {
  return postJson<WorkspaceResult>('workspace', { action: 'create' } satisfies WorkspaceRequest)
}

/** 取消注册工作区。 */
export function reqDeleteWorkspace(workspaceId: string) {
  return postJson<WorkspaceResult>('workspace', { action: 'delete', workspaceId } satisfies WorkspaceRequest)
}

/** 查询患者列表。 */
export function reqListPatients() {
  return postJson<PatientResult>('patients', { action: 'list' } satisfies PatientRequest)
}

/** 查询当前患者。 */
export function reqCurrentPatient() {
  return postJson<PatientResult>('patients', { action: 'current' } satisfies PatientRequest)
}

/** 切换当前患者。 */
export function reqSelectPatient(key: string) {
  return postJson<PatientResult>('patients', { action: 'select', key } satisfies PatientRequest)
}

/** 新增患者。 */
export function reqAddPatient(key: string, name: string, operationId: string) {
  return postJson<PatientResult>('patients', { action: 'add', key, name, operationId } satisfies PatientRequest)
}

/** 修改患者姓名。 */
export function reqRenamePatient(key: string, name: string, operationId: string) {
  return postJson<PatientResult>('patients', { action: 'rename', key, name, operationId } satisfies PatientRequest)
}

/** 删除患者。 */
export function reqDeletePatient(key: string, operationId: string) {
  return postJson<PatientResult>('patients', { action: 'delete', key, operationId } satisfies PatientRequest)
}

/** 查询 Git 同步状态。 */
export function reqSyncStatus() {
  return postJson<SyncResult>('sync', { action: 'status' })
}

/** 重试 Git 同步。 */
export function reqRetrySync() {
  return postJson<SyncResult>('sync', { action: 'retry' })
}
