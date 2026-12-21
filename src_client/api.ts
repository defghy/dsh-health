import type {
  AuthorizationResult, MedicalPreviewResult, MedicalStatusResult, MedicalUploadBatchResult, PatientResult, PullCheckResult, PullResult, ReportDownload, ReportsResult, RepositoryResult, SyncResult, WorkspaceResult,
} from '@host/types'

async function post(path: string, body: Record<string, unknown>) {
  const response = await fetch(`api/dsh-health/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new Error(`Health request failed (${response.status})`)
  return response
}

function readResult<T>(result: T & { stack?: string }): T {
  if (result.stack) console.log(result.stack)
  return result
}

async function postJson<TResult>(path: string, body: Record<string, unknown> = {}): Promise<TResult> {
  const response = await post(path, body)
  return readResult(await response.json())
}

/** 查询 GitHub 授权状态。 */
export function reqAuthStatus() {
  return postJson<AuthorizationResult>('github/auth?action=status')
}

/** 解除 GitHub 授权。 */
export function reqDisconnectAuth() {
  return postJson<AuthorizationResult>('github/auth?action=disconnect')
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
export function reqDisconnectRepo() {
  return postJson<RepositoryResult>('github/repo?action=disconnect')
}

// 按行读取下载进度，保留跨网络分块的半行数据。
export async function reqDownloadRepo(fullName: string, report: ReportDownload): Promise<RepositoryResult> {
  const response = await post('github/repo?action=download', { fullName })
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let pending = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) throw new Error('Missing download result')
    const lines = (pending + value).split('\n')
    pending = lines.pop()
    for (const line of lines) {
      const event = JSON.parse(line)
      if (event.result) return readResult(event.result)
      report(event.progress)
    }
  }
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
export function reqDeletePatient(key: string, operationId: string) {
  return postJson<PatientResult>('patients?action=delete', { key, operationId })
}

/** 查询 Git 同步状态。 */
export function reqSyncStatus() {
  return postJson<SyncResult>('sync?action=status')
}

export function reqCheckPull() {
  return postJson<PullCheckResult>('sync?action=checkPull')
}

export function reqPull() {
  return postJson<PullResult>('sync?action=pull')
}

/** 重试 Git 同步。 */
export function reqRetrySync() {
  return postJson<SyncResult>('sync?action=retry')
}

export function reqMedicalStatus() {
  return postJson<MedicalStatusResult>('medical?action=status')
}

export function reqPreviewMedicalFiles(files: File[]) {
  return postMedicalFiles<MedicalPreviewResult>('preview-batch', files)
}

export function reqUploadMedicalFiles(files: File[]) {
  return postMedicalFiles<MedicalUploadBatchResult>('upload-batch', files)
}

async function postMedicalFiles<T>(action: 'preview-batch' | 'upload-batch', files: File[]): Promise<T> {
  const body = new FormData()
  for (const file of files) body.append('file', file)
  const response = await fetch(`api/dsh-health/medical?action=${action}`, { method: 'POST', body })
  if (!response.ok) throw new Error(`Health request failed (${response.status})`)
  return readResult(await response.json())
}

export function reqReports() {
  return postJson<ReportsResult>('medical?action=reports')
}
