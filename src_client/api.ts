import type {
  AuthorizationResult, MedicalStatusResult, MedicalUploadBatchResult, PatientResult, RepositoryResult, SyncResult, WorkspaceResult,
} from '../src_host/types'

async function postJson<TResult>(path: string, body: Record<string, unknown> = {}): Promise<TResult> {
  const response = await fetch(`api/dsh-health/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`Health request failed (${response.status})`)
  return response.json()
}

/** 查询 GitHub 授权状态。 */
export function reqAuthStatus() {
  return postJson<AuthorizationResult>('github/auth?action=status')
}

/** 解除 GitHub 授权。 */
export function reqDisconnectAuth(bindingId?: string | null) {
  return postJson<AuthorizationResult>('github/auth?action=disconnect', { bindingId })
}

/** 使用 PAT 授权 GitHub。 */
export function reqAuthorizePat(pat: string) {
  return postJson<AuthorizationResult>('github/auth?action=authorize', { pat })
}

/** 查询仓库绑定状态。 */
export function reqRepoStatus() {
  return postJson<RepositoryResult>('github/repo?action=status')
}

/** 查找健康仓库。 */
export function reqFindRepo() {
  return postJson<RepositoryResult>('github/repo?action=find')
}

/** 重试仓库清理。 */
export function reqRetryRepoCleanup() {
  return postJson<RepositoryResult>('github/repo?action=retryCleanup')
}

/** 解除仓库绑定。 */
export function reqDisconnectRepo(bindingId?: string | null) {
  return postJson<RepositoryResult>('github/repo?action=disconnect', { bindingId })
}

/** 下载仓库。 */
export function reqDownloadRepo(fullName: string) {
  return postJson<RepositoryResult>('github/repo?action=download', { fullName })
}

/** 创建仓库。 */
export function reqCreateRepo(fullName?: string) {
  return postJson<RepositoryResult>('github/repo?action=create', { fullName })
}

/** 查询工作区注册状态。 */
export function reqWorkspaceStatus() {
  return postJson<WorkspaceResult>('workspace?action=status')
}

/** 注册工作区。 */
export function reqCreateWorkspace() {
  return postJson<WorkspaceResult>('workspace?action=create')
}

/** 取消注册工作区。 */
export function reqDeleteWorkspace(workspaceId: string) {
  return postJson<WorkspaceResult>('workspace?action=delete', { workspaceId })
}

/** 查询患者列表。 */
export function reqListPatients() {
  return postJson<PatientResult>('patients?action=list')
}

/** 查询当前患者。 */
export function reqCurrentPatient() {
  return postJson<PatientResult>('patients?action=current')
}

/** 切换当前患者。 */
export function reqSelectPatient(key: string) {
  return postJson<PatientResult>('patients?action=select', { key })
}

/** 新增患者。 */
export function reqAddPatient(key: string, name: string, operationId: string) {
  return postJson<PatientResult>('patients?action=add', { key, name, operationId })
}

/** 修改患者姓名。 */
export function reqRenamePatient(key: string, name: string, operationId: string) {
  return postJson<PatientResult>('patients?action=rename', { key, name, operationId })
}

/** 删除患者。 */
export function reqDeletePatient(key: string, operationId: string, bindingId: string) {
  return postJson<PatientResult>('patients?action=delete', { key, operationId, bindingId })
}

/** 查询 Git 同步状态。 */
export function reqSyncStatus() {
  return postJson<SyncResult>('sync?action=status')
}

/** 重试 Git 同步。 */
export function reqRetrySync() {
  return postJson<SyncResult>('sync?action=retry')
}

export function reqMedicalStatus(bindingId: string) {
  return postJson<MedicalStatusResult>('medical?action=status', { bindingId })
}

export async function reqUploadMedicalFiles(bindingId: string, files: File[]): Promise<MedicalUploadBatchResult> {
  const body = new FormData()
  body.set('bindingId', bindingId)
  for (const file of files) body.append('file', file)
  const response = await fetch('api/dsh-health/medical?action=upload-batch', { method: 'POST', body })
  if (!response.ok) throw new Error(`Health request failed (${response.status})`)
  return response.json()
}
