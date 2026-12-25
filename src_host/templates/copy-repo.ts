import { cp, lstat } from 'node:fs/promises'
import { basename, join, relative, sep } from 'node:path'
import { readBranch } from '@host/api-github'
import type { GitHubRepository } from '@host/types'
import { templateRoot as source, skillsDir, healthType, toolsFile } from './install-skills'

// 将模板复制到尚无提交的项目，重试时保留已存在的文件。
export async function copyRepositoryTemplate({ localProjectPath: dir, branch }: GitHubRepository) {
  if (await readBranch(dir, branch)) return []
  // npm 会处理包内名为 .gitignore 的文件，复制时再恢复文件名。
  const gitignore = join(source, 'gitignore.template')
  const paths = ['.gitignore']
  await cp(source, dir, {
    recursive: true,
    force: false,
    async filter(path) {
      // 技能、共用工具及类型由 installSkills 统一安装。
      if (path === skillsDir || path === healthType || path === toolsFile) return false
      if (path === gitignore || basename(path).toLowerCase() === '.git') return false
      const info = await lstat(path)
      if (info.isFile()) paths.push(relative(source, path).split(sep).join('/'))
      return info.isFile() || info.isDirectory()
    },
  })
  await cp(gitignore, join(dir, '.gitignore'), { force: false })
  return paths
}
