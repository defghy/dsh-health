---
name: git-release
description: 当用户要求更新或发布 Health、创建或更新 Health PR 与 CHANGELOG.md 文案时使用。经确认后提交 Health PR，发布时按 Health 版本提交 DSH Go 市场升级 PR。
---

# 提交 Health PR 并同步 DSH Go 市场

GitHub 操作统一使用 `gh`。先撰写描述并等待用户确认，再按顺序发布。不擅自合并 PR。

## 确定改动范围

- 用 `git branch --show-current` 获取源分支，用 `git status --short --branch` 检查工作区。目标分支固定为 `main`，不从已有 PR 或仓库默认分支推断。若当前就在 `main` 或 HEAD 处于分离状态，提示用户指定源分支。
- 用 `gh api repos/defghy/dsh-health/commits/main --jq .sha` 获取远端 main 的提交。用 `git cat-file -e <sha>` 确认本地可用，以下用该 SHA 作为 `<base>`。若缺少目标提交且 HEAD 已推送，可用 `gh api "repos/defghy/dsh-health/compare/<main的SHA>...<HEAD的SHA>" -H 'Accept: application/vnd.github.diff'` 查看差异。若只能使用本地的 `origin/main`，注明基准可能过期。无法确定基准时说明原因。
- 本地比较用 `git diff --stat <base>...HEAD`、`git diff <base>...HEAD` 和 `git log --oneline <base>..HEAD`。撰写描述前还要检查 `git diff HEAD` 和未跟踪的新文件，将所有待提交的改动纳入比较。没有差异时说明比较范围，避免生成空泛文案。

## 撰写描述

先读最终差异，再用相关源码、测试、OpenSpec 变更提案及关联 Issue 核对意图。大范围改动按功能分批阅读。只写实际落地的行为，避免逐条复述提交或罗列文件。

每次生成或更新 PR 时，读取当前工作区根目录 `package.json` 的 `version` 字段作为最新版本号。标题统一使用 `v<版本号> <中文改动概述>`，例如 `v0.1.3 修复队列处理问题`。更新时替换旧版本前缀，避免重复添加。

正文放在单独的 Markdown 代码块中，优先使用仓库 PR 模板。没有模板时只写 `## 主要改动`。

- PR 和更新日志只写功能、逻辑变化及新增许可证等实质改动。版本号只放在标题中，正文略去版本调整、标点、格式和措辞修改。
- 每条尽量用一句短话说清变化，省略实现细节。例如“新增 MIT 许可证。”或“每分钟检查 GitHub 更新并尝试拉取。”
- 避免推测需求、关联 Issue 或泄露凭据和个人健康数据。

## 等待用户确认

展示完整的 Health PR 标题和正文，询问「是否按以上内容更新 CHANGELOG.md、提交并推送当前项目的全部改动，然后创建或更新 PR？」用户要求更新或发布 Health 时，一并展示市场 PR 的标题和正文，两个 PR 一次确认。仅处理 Health PR 或文案时跳过市场同步。

停下来等待用户明确同意。即使用户最初要求“提 PR”，也要在展示文案后确认。

确认前不得修改 `CHANGELOG.md`、暂存、提交、推送或写入 GitHub。用户要求修改文案时，展示修改后的完整文案并再次询问。用户拒绝或仅需文案时，结束流程。

## 发布

用户明确同意后，按以下顺序执行。

### 1. 更新 CHANGELOG.md

将用户确认的 PR 标题和主要改动原文同步到仓库根目录的 `CHANGELOG.md`。

- 沿用文件已有格式。文件不存在或为空时，以 `# 更新日志` 开头，用 `## <PR 标题>（<源分支>）` 作为条目标题，下方列出主要改动。
- 新条目放在最前面。同一分支的同一 PR 已有条目时原地更新，保留其他条目和人工补充。

### 2. 提交并推送全部改动

- 在仓库根目录执行 `git add -A`，用 `git diff --cached` 核对全部改动，包括版本号、更新日志、新增和删除的文件。有暂存改动时执行 `git commit -m "<改动概述>"`，否则跳过提交。
- 用 `git push origin HEAD:refs/heads/<当前分支>` 推送源分支。提交或推送失败时停止并说明原因。
- 用 `gh api repos/defghy/dsh-health/commits/<当前分支> --jq .sha` 确认远端提交与本地 HEAD 一致。

### 3. 创建或更新 PR

用 `gh pr list --state open --base main --head "<当前分支>"` 查找同方向的开放 PR。

- 没有开放 PR 时，用 `gh pr create --base main --head "<当前分支>" --title "<标题>" --body-file <临时文件>` 创建。
- 已有 PR 时，用 `gh pr view <编号> --json title,body,baseRefName,headRefName,headRefOid` 核对分支和最新正文，保留人工说明、截图、链接和勾选状态，用 `gh pr edit <编号> --title "<标题>" --body-file <临时文件>` 更新。

完成后核对 PR 的 `headRefOid` 与本地 HEAD 一致，保留 PR 链接供最终汇报。

### 4. 提交 DSH Go 市场升级 PR

1. 读取 Health 项目根目录 `package.json` 的 `version`。
2. 进入 `/home/hy911/project/tools/dsh-go-market`，将 `plugins/@yuhufe__dsh-health.json` 的 `version` 更新为该版本号，仅提交这个文件。
3. 在市场仓库当前分支执行 `git fetch upstream main && git merge upstream/main`，然后用 `git push origin HEAD` 推送当前分支。用 `gh pr create -R ccch1mneyyy/dsh-go-market --base main --head "defghy:$(git branch --show-current)"` 提交已确认的市场 PR。

返回 Health 和市场的 PR 链接。
