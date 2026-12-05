import fs from 'node:fs'
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { add, commit, setConfig, writeRef } from 'isomorphic-git'
import {
  cloneRepository, createRepository, getRepository, githubUrl,
  isFullName, listRepositories, pushRepository, RepositoryFailure,
} from '../../api-github'
import { getCtx } from '../../global'
import { getGitHubSettings, saveGitHubSettings } from '../../store/github'
import { copyHealthParseFiles, healthParseFilesPath } from '../../templates'
import type { GitHubRepository, RepositoryRequest, RepositoryResult } from '../../types'
import { parseReqQuery } from '../utils'

type RepositoryAction = RepositoryRequest['action']
type RepositoryPayload = { action: RepositoryAction; fullName?: unknown }
type RepositoryActionHandler = (payload: RepositoryPayload) => RepositoryResult | Promise<RepositoryResult>

const actionHandlers: Record<RepositoryAction, RepositoryActionHandler> = {
  status: getStatus,
  list,
  create,
  download,
}

let changingRepository = false

/** 校验仓库接口的请求参数，并将处理结果转为 JSON 响应。 */
export async function handleRepository(request: Request) {
  const payload = await parseReqQuery<RepositoryPayload>(request)
  if (typeof payload?.action !== 'string' || !Object.hasOwn(actionHandlers, payload.action)) {
    return Response.json({ ok: false, error: 'repoInvalid' }, { status: 400 })
  }

  if (!getGitHubSettings().pat) return Response.json({ ok: false, error: 'invalidPat' })

  const { action } = payload
  const changesRepository = action === 'create' || action === 'download'
  if (changesRepository) {
    if (changingRepository) return Response.json({ ok: false, error: 'repoBusy' })
    changingRepository = true
  }

  try {
    return Response.json(await actionHandlers[action](payload))
  } catch (error) {
    return Response.json(repositoryFailure(error))
  } finally {
    if (changesRepository) changingRepository = false
  }
}

/** 返回当前已配置的仓库名称和本地路径。 */
function getStatus(): RepositoryResult {
  const { repositoryUrl, localProjectPath } = getGitHubSettings()
  const fullName = repositoryUrl?.startsWith(githubUrl)
    ? repositoryUrl.slice(githubUrl.length).replace(/\.git$/, '')
    : null
  const repository = isFullName(fullName) && localProjectPath ? { fullName, localProjectPath } : null
  return { ok: true, action: 'status', repository }
}

/** 列出当前 PAT 可访问的仓库。 */
async function list(): Promise<RepositoryResult> {
  return { ok: true, action: 'list', repositories: await listRepositories() }
}

/** 创建并切换到私有 health 仓库，推送初始化内容后登记工作区。 */
async function create(): Promise<RepositoryResult> {
  const fullName = await createRepository({ name: 'health', private: true })
  let repository: GitHubRepository | undefined
  try {
    repository = await replaceLocalRepository(fullName)
    await initializeRepository(repository)
    await registerHealthWorkspace(repository.localProjectPath)
    return { ok: true, action: 'create', repository }
  } catch (error) {
    return repositoryFailure(error, fullName, repository)
  }
}

/** 在新仓库的 main 分支提交技能模板，并推送到 GitHub。 */
async function initializeRepository({ fullName, localProjectPath }: GitHubRepository) {
  const repository = { fs, dir: localProjectPath }
  const branch = 'main'
  const branchRef = `refs/heads/${branch}`
  await writeRef({ ...repository, ref: 'HEAD', value: branchRef, symbolic: true, force: true })
  await copyHealthParseFiles(localProjectPath)
  await add({ ...repository, filepath: healthParseFilesPath, force: true })
  await commit({
    ...repository,
    message: 'Initialize Health repository',
    author: { name: 'DSH Health', email: 'dsh-health@localhost' },
  })

  await setConfig({ ...repository, path: `branch.${branch}.remote`, value: 'origin' })
  await setConfig({ ...repository, path: `branch.${branch}.merge`, value: branchRef })
  await pushRepository(fullName, localProjectPath, branch)
}

/** 将「健康管理」工作区绑定到当前仓库目录。 */
async function registerHealthWorkspace(localProjectPath: string) {
  const title = '健康管理'
  const { workspaceRegistry } = getCtx()
  try {
    const workspace = await workspaceRegistry.resolveByPath(localProjectPath)
    for (const previous of workspaceRegistry.list()) {
      if (previous.title === title && previous.id !== workspace?.id) {
        await workspaceRegistry.delete(previous.id)
      }
    }
    if (!workspace) await workspaceRegistry.create(localProjectPath, title)
    else if (workspace.title !== title) await workspace.setTitle(title)
  } catch {
    throw new RepositoryFailure('repoWorkspaceFailed')
  }
}

/** 确认可访问所选仓库后，将它下载到本地。 */
async function download(payload: RepositoryPayload): Promise<RepositoryResult> {
  if (typeof payload.fullName !== 'string') return { ok: false, error: 'repoInvalid' }
  const fullName = await getRepository(payload.fullName)
  const repository = await replaceLocalRepository(fullName)
  return { ok: true, action: 'download', repository }
}

/** 将仓库操作异常转换为接口响应，并返回已经完成的创建和切换结果。 */
function repositoryFailure(error: unknown, createdFullName?: string, repository?: GitHubRepository): RepositoryResult {
  return {
    ok: false,
    error: error instanceof RepositoryFailure ? error.error : 'repoLocalError',
    createdFullName,
    repository,
  }
}

/** 解析 DSH 数据目录的绝对路径，默认使用 `~/.dsh`。 */
function getDataDirectory() {
  const home = process.env.DSH_HOME
  if (!home?.trim()) return join(homedir(), '.dsh')
  if (home === '~') return homedir()
  if (home.startsWith('~/') || home.startsWith('~\\')) return join(homedir(), home.slice(2))
  return resolve(home)
}

/** 克隆仓库并保存新配置，失败时回滚本地目录。 */
async function replaceLocalRepository(fullName: string): Promise<GitHubRepository> {
  const name = fullName.split('/')[1]
  if (process.platform === 'win32' && /(?:\.$|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$))/i.test(name)) {
    throw new RepositoryFailure('repoInvalid')
  }
  const dataDirectory = getDataDirectory()
  const destination = join(dataDirectory, 'health_repo')
  const localProjectPath = join(destination, name)
  await mkdir(dataDirectory, { recursive: true })
  const backupDirectory = await mkdtemp(join(dataDirectory, '.health-repo-'))
  const backup = join(backupDirectory, 'previous')
  let hasBackup = false
  let hasDestination = false
  let committed = false
  try {
    try {
      await rename(destination, backup)
      hasBackup = true
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    await mkdir(destination)
    hasDestination = true
    await cloneRepository(fullName, localProjectPath)
    try {
      await saveGitHubSettings({ repositoryUrl: `${githubUrl}${fullName}`, localProjectPath })
    } catch {
      throw new RepositoryFailure('storageUnavailable')
    }
    committed = true
  } catch (error) {
    if (hasDestination) await rm(destination, { recursive: true, force: true, maxRetries: 3 })
    if (hasBackup) {
      await rename(backup, destination)
      hasBackup = false
    }
    throw error
  } finally {
    // A failed restoration leaves the backup directory available for recovery.
    if (!hasBackup || committed) {
      await rm(backupDirectory, { maxRetries: 3, recursive: true, force: true }).catch(() => {})
    }
  }
  return { fullName, localProjectPath }
}
