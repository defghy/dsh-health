import fs from 'node:fs'
import { lstat, mkdir, readdir, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join, relative, resolve } from 'node:path'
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

/** 创建私有 health 仓库，完成本地设置后推送初始提交。 */
async function create(): Promise<RepositoryResult> {
  const fullName = await createRepository({ name: 'health', private: true })
  return selectRepository(fullName, 'create')
}

/** 下载所选仓库并完成本地设置。 */
async function download(payload: RepositoryPayload): Promise<RepositoryResult> {
  if (typeof payload.fullName !== 'string') return { ok: false, error: 'repoInvalid' }
  const fullName = await getRepository(payload.fullName)
  return selectRepository(fullName, 'download')
}

async function selectRepository(fullName: string, action: 'create' | 'download'): Promise<RepositoryResult> {
  let repository: GitHubRepository | undefined
  try {
    repository = await replaceLocalRepository(fullName)
    try {
      await copyHealthParseFiles(repository.localProjectPath)
    } catch {
      throw new RepositoryFailure('repoSkillFailed')
    }
    await registerHealthWorkspace(repository.localProjectPath)
    if (action === 'create') await pushInitialCommit(repository)
    return { ok: true, action, repository }
  } catch (error) {
    return repositoryFailure(error, action === 'create' ? fullName : undefined, repository)
  }
}

/** 将已安装的技能模板提交到新仓库的 main 分支，并推送到 GitHub。 */
async function pushInitialCommit({ fullName, localProjectPath }: GitHubRepository) {
  const repository = { fs, dir: localProjectPath }
  const branch = 'main'
  const branchRef = `refs/heads/${branch}`
  await writeRef({ ...repository, ref: 'HEAD', value: branchRef, symbolic: true, force: true })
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
    const workspace = await workspaceRegistry.create(localProjectPath, title)
    if (workspace.title !== title) await workspace.setTitle(title)
  } catch {
    throw new RepositoryFailure('repoWorkspaceFailed')
  }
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

/** 保留工作区目录，清空所选仓库的内容后重新克隆。 */
async function replaceLocalRepository(fullName: string): Promise<GitHubRepository> {
  const name = fullName.split('/')[1]
  if (process.platform === 'win32' && /(?:\.$|^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$))/i.test(name)) {
    throw new RepositoryFailure('repoInvalid')
  }
  const dataDirectory = getDataDirectory()
  const destination = join(dataDirectory, 'health_repo')
  const localProjectPath = join(destination, name)
  const repository = { fullName, localProjectPath }

  for (const directory of [destination, localProjectPath]) {
    await mkdir(directory, { recursive: true })
    // 只清理插件目录里的内容，避免通过符号链接指向其他目录。
    if (!(await lstat(directory)).isDirectory()) throw new RepositoryFailure('repoLocalError')
  }
  const entries = await readdir(localProjectPath)

  // 删除可能只完成一部分，先清除会指向被替换目录的配置。
  const previousPath = getGitHubSettings().localProjectPath
  if (previousPath && relative(previousPath, localProjectPath) === '') await saveRepositorySelection(null)
  try {
    for (const entry of entries) {
      await rm(join(localProjectPath, entry), { recursive: true, force: true, maxRetries: 3 })
    }
  } catch {
    throw new RepositoryFailure('repoDeleteFailed')
  }
  await cloneRepository(fullName, localProjectPath)
  await saveRepositorySelection(repository)
  return repository
}

async function saveRepositorySelection(repository: GitHubRepository | null) {
  try {
    await saveGitHubSettings({
      repositoryUrl: repository ? `${githubUrl}${repository.fullName}` : null,
      localProjectPath: repository?.localProjectPath ?? null,
    })
  } catch {
    throw new RepositoryFailure('storageUnavailable')
  }
}
