import { createElement as h } from 'react'
import { HealthPanel } from './HealthPanel'

interface ClientContext {
  effect(setup: () => () => void, label: string): () => void
  locale: {
    register(namespace: string, dictionaries: Record<string, Record<string, string>>): () => void
    bind(namespace: string): (key: string) => string
  }
  slots: {
    inject(name: 'main' | 'sidebar.panellist', setup: () => () => void): void
    register(options: { name: 'main'; key: string; locale: string }, component: typeof HealthPanel): () => void
    register(
      options: { name: 'sidebar.panellist'; id: string; label: () => string; locale: string },
      component: typeof HealthIcon
    ): () => void
  }
}

const panelId = 'dsh-health'
const locale = 'health'

function HealthIcon({ size = 16 }: { size?: number }) {
  return h(
    'svg',
    {
      viewBox: '0 0 24 24',
      width: size,
      height: size,
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.75,
      strokeLinejoin: 'round',
      'aria-hidden': true,
    },
    h('path', { d: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z' })
  )
}

export const inject = ['slots', 'locale']

export function apply(ctx: ClientContext) {
  ctx.effect(
    () =>
      ctx.locale.register(locale, {
        zh: {
          panel: 'Health',
          githubAuthorization: 'GitHub 授权',
          pat: 'GitHub 个人访问令牌（PAT）',
          authorize: '授权',
          authorizing: '正在验证 PAT…',
          loading: '正在读取 GitHub 授权状态…',
          authorized: '已授权',
          disconnect: '断开连接',
          disconnecting: '正在断开…',
          retry: '重试',
          createFineGrainedPat: '创建细粒度 PAT',
          createClassicPat: '创建经典 PAT',
          manageFineGrainedPat: '配置细粒度 PAT',
          manageClassicPat: '配置经典 PAT',
          patPermissions: '验证账号无需给 PAT 添加权限。授权成功后，PAT 会保存在本机。',
          invalidPat: 'PAT 无效或已过期，请检查后重新输入。',
          githubDenied: 'GitHub 拒绝了请求或触发限流，请检查令牌设置或稍后重试。',
          githubUnavailable: '无法验证 GitHub 账号，请检查网络后重试。',
          storageUnavailable: '无法读取或保存本地 GitHub 凭据，请重试。',
          connectionError: '无法连接到 DSH Host，请重试。',
          githubRepository: 'GitHub 仓库',
          repoName: '仓库名称',
          repoLocalPath: '本地路径',
          repoStatusLoading: '正在读取仓库设置…',
          repoReconfigure: '重新设置仓库',
          repoReplaceNotice: '下载会替换所选仓库的本地内容。该目录中尚未推送的改动会被清除。',
          repoListLoading: '正在加载可访问的仓库…',
          repoListEmpty: '此 PAT 下没有可用的仓库，你可以新建一个私有仓库。',
          repoSelect: '已有仓库',
          repoSelectPlaceholder: '请选择仓库',
          repoDownload: '下载',
          repoCreate: '新建仓库',
          repoConfirmPrivate: '将在当前 GitHub 账号下创建这个私有仓库。创建需要 PAT 的仓库管理权限。',
          repoConfirmDownload: '创建后会下载并设为 Health 仓库，然后将技能模板提交并推送到 main。推送需要 PAT 的 Contents 读写权限。',
          repoContinue: '确认，继续',
          repoCreateAndDownload: '确认创建并初始化',
          repoCancel: '取消',
          repoCreating: '正在创建并初始化私有仓库…',
          repoDownloading: '正在下载仓库…',
          repoBusy: '正在处理另一个仓库操作，请稍候再试。',
          repoListFailed: '无法读取仓库列表，请检查网络后重试。',
          repoCreateFailed: '无法创建 health。若已有同名仓库，请从列表中选择它。也可以检查 PAT 的创建权限后重试。',
          repoCreateAccessDenied: 'GitHub 拒绝了创建请求。细粒度 PAT 需要将 Repository creation 或 Administration 设为 Read and write。经典 PAT 需要勾选 repo。若遇到限流，请稍后重试。',
          repoDownloadFailed: '下载失败，请检查网络和 PAT 对该仓库的读取权限后重试。',
          repoSkillFailed: '仓库已下载，但未能写入 .agents/skills/health-parse-files 下的技能模板。',
          repoPushFailed: '仓库已创建，但未能将技能模板推送到 main。请检查网络和 PAT 的 Contents 读写权限。',
          workspaceCreateFailed: '仓库已下载，但未能登记「健康管理」工作区。',
          workspaceCreating: '正在登记工作区…',
          repoAccessDenied: 'GitHub 拒绝了仓库请求或触发限流，请检查 PAT 的仓库访问权限，或稍后重试。',
          repoInvalid: '仓库名称无效，或当前系统不支持将它用作文件夹名。',
          repoDeleteFailed: '无法清理仓库里的旧文件。请停止该工作区下正在运行的任务，关闭使用该目录的终端后重试。',
          repoLocalError: '无法更新本地仓库目录，请检查 DSH 数据目录的权限和磁盘空间后重试。',
        },
        en: {
          panel: 'Health',
          githubAuthorization: 'GitHub authorization',
          pat: 'GitHub personal access token (PAT)',
          authorize: 'Authorize',
          authorizing: 'Verifying PAT…',
          loading: 'Checking GitHub authorization…',
          authorized: 'Authorized',
          disconnect: 'Disconnect',
          disconnecting: 'Disconnecting…',
          retry: 'Retry',
          createFineGrainedPat: 'Create a fine-grained PAT',
          createClassicPat: 'Create a classic PAT',
          manageFineGrainedPat: 'Configure fine-grained PAT',
          manageClassicPat: 'Configure classic PAT',
          patPermissions:
            'Account verification requires no additional token permissions. Your PAT is saved locally after authorization.',
          invalidPat: 'The PAT is invalid or expired. Check it and try again.',
          githubDenied: 'GitHub denied or rate-limited the request. Check the token settings or try again later.',
          githubUnavailable: 'Could not verify the GitHub account. Check your connection and try again.',
          storageUnavailable: 'Could not read or save local GitHub credentials. Try again.',
          connectionError: 'Could not connect to the DSH Host. Try again.',
          githubRepository: 'GitHub repository',
          repoName: 'Repository name',
          repoLocalPath: 'Local path',
          repoStatusLoading: 'Checking repository settings…',
          repoReconfigure: 'Change repository',
          repoReplaceNotice: 'Downloading replaces the local contents of the selected repository, including any unpushed changes.',
          repoListLoading: 'Loading accessible repositories…',
          repoListEmpty: 'No repositories are available to this PAT. You can create a private repository.',
          repoSelect: 'Existing repository',
          repoSelectPlaceholder: 'Select a repository',
          repoDownload: 'Download',
          repoCreate: 'New repository',
          repoConfirmPrivate: 'This private repository will be created under your GitHub account. Your PAT needs repository administration permission.',
          repoConfirmDownload: 'Health will download and select the new repository for this device, then commit and push the skill template to main. The push requires Contents read and write permission.',
          repoContinue: 'Confirm and continue',
          repoCreateAndDownload: 'Confirm creation and initialization',
          repoCancel: 'Cancel',
          repoCreating: 'Creating and initializing the private repository…',
          repoDownloading: 'Downloading repository…',
          repoBusy: 'Another repository operation is in progress. Try again shortly.',
          repoListFailed: 'Could not load repositories. Check your connection and try again.',
          repoCreateFailed: 'Could not create health. If the repository already exists, select it from the list. You can also check your PAT permissions and try again.',
          repoCreateAccessDenied: 'GitHub denied the create request. For a fine-grained PAT, set Repository creation or Administration to Read and write. For a classic PAT, enable the repo scope. If you hit a rate limit, try again later.',
          repoDownloadFailed: 'Download failed. Check your connection and ensure your PAT can read this repository.',
          repoSkillFailed: 'The repository was downloaded, but the skill template could not be installed in .agents/skills/health-parse-files.',
          repoPushFailed: 'The repository was created, but the skill template could not be pushed to main. Check your connection and the PAT’s Contents read and write permission.',
          workspaceCreateFailed: 'The repository was downloaded, but the “健康管理” workspace could not be registered.',
          workspaceCreating: 'Registering workspace…',
          repoAccessDenied: 'GitHub denied or rate-limited the request. Check your PAT repository access or try again later.',
          repoInvalid: 'This repository name is invalid or cannot be used as a folder name on this system.',
          repoDeleteFailed: 'Could not clear the old repository files. Stop any running tasks in this workspace and close any terminals using it, then try again.',
          repoLocalError: 'Could not update the local repository folder. Check access to the DSH data directory and available disk space.',
        },
      }),
    'health: dictionaries'
  )
  const t = ctx.locale.bind(locale)

  ctx.slots.inject('main', () =>
    ctx.slots.register(
      {
        name: 'main',
        key: panelId,
        locale,
      },
      HealthPanel
    )
  )

  ctx.slots.inject('sidebar.panellist', () =>
    ctx.slots.register(
      {
        name: 'sidebar.panellist',
        id: panelId,
        label: () => t('panel'),
        locale,
      },
      HealthIcon
    )
  )
}
