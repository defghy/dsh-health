---
name: github-pr
description: 当用户说 "提 PR"; "生成pr"; "生成 PR"; "写 PR 描述" 或要求创建、更新 GitHub PR 文案时使用。根据当前分支合入 main 的实际差异生成中文标题和改动描述，并同步到 CHANGELOG.md。
---

# 生成当前分支合入 main 的 PR

“生成pr”默认在对话中给出可复制的标题和 Markdown 正文。仅在用户明确要求发布、创建或更新时写入 GitHub。GitHub 操作统一使用 `gh`。用户要求提 PR、创建或更新 PR 时，按下方发布步骤提交并推送当前项目的全部改动。其他情况下不擅自提交或推送，不擅自合并。

## 确定改动范围

- 用 `git branch --show-current` 获取源分支，用 `git status --short --branch` 检查工作区。目标分支固定为 `main`，不从已有 PR 或仓库默认分支推断。若当前就在 `main` 或 HEAD 处于分离状态，提示用户指定源分支。
- 用 `gh api repos/{owner}/{repo}/commits/main --jq .sha` 获取远端 main 的提交。用 `git cat-file -e <sha>` 确认本地可用，以下用该 SHA 作为 `<base>`。若缺少目标提交且 HEAD 已推送，可用 `gh api "repos/{owner}/{repo}/compare/<main的SHA>...<HEAD的SHA>" -H 'Accept: application/vnd.github.diff'` 查看差异。若只能使用本地的 `origin/main`，注明基准可能过期。无法确定基准时说明原因。
- 本地比较用 `git diff --stat <base>...HEAD`、`git diff <base>...HEAD` 和 `git log --oneline <base>..HEAD`。仅生成文案时描述已提交的差异，单独提醒未提交的改动。发布时还要检查 `git diff HEAD` 和未跟踪的新文件，将所有待提交的改动纳入比较。没有差异时说明比较范围，避免生成空泛文案。

## 撰写描述

先读最终差异，再用相关源码、测试、OpenSpec 变更提案及关联 Issue 核对意图。大范围改动按功能分批阅读。只写实际落地的行为，避免逐条复述提交或罗列文件。

每次生成或更新 PR 时，读取当前工作区根目录 `package.json` 的 `version` 字段作为最新版本号。仅生成文案时，若版本变更尚未提交，提醒用户。标题统一使用 `v<版本号> <中文改动概述>`，例如 `v0.1.3 修复队列处理问题`。更新时替换旧版本前缀，避免重复添加。

正文放在单独的 Markdown 代码块中，优先使用仓库 PR 模板。没有模板时只写 `## 主要改动`。

- PR 和更新日志只写功能、逻辑变化及新增许可证等实质改动。版本号只放在标题中，正文略去版本调整、标点、格式和措辞修改。
- 每条尽量用一句短话说清变化，省略实现细节。例如“新增 MIT 许可证。”或“每分钟检查 GitHub 更新并尝试拉取。”
- 避免推测需求、关联 Issue 或泄露凭据和个人健康数据。

## 同步 CHANGELOG.md

生成或更新 PR 文案后，即使只在对话中给出文案，也将 PR 标题和主要改动原文同步到仓库根目录的 `CHANGELOG.md`。没有实际改动时跳过此步。

- 沿用文件已有格式。文件不存在或为空时，以 `# 更新日志` 开头，用 `## <PR 标题>（<源分支>）` 作为条目标题，下方列出主要改动。
- 新条目放在最前面。同一分支的同一 PR 已有条目时原地更新，保留其他条目和人工补充。完成后告知用户已更新本地文件。

## 发布

创建和更新 PR 都按以下顺序操作。

1. 用 `gh pr list --state open --base main --head "<当前分支>"` 查找同方向的 PR。
2. 同步 `CHANGELOG.md` 后，在仓库根目录执行 `git add -A`，用 `git diff --cached` 核对全部改动，包括版本号、更新日志、新增和删除的文件。有暂存改动时执行 `git commit -m "<改动概述>"`，否则跳过提交。
3. 用 `git push origin HEAD:refs/heads/<当前分支>` 推送源分支。提交或推送失败时停止并说明原因。
4. 用 `gh api repos/{owner}/{repo}/commits/<当前分支> --jq .sha` 确认远端提交与本地 HEAD 一致。
5. 没有同方向的开放 PR 时，用 `gh pr create --base main --head "<当前分支>" --title "<标题>" --body-file <临时文件>` 创建。已有 PR 时，用 `gh pr view <编号> --json title,body,baseRefName,headRefName,headRefOid` 核对分支和最新正文，保留人工说明、截图、链接和勾选状态，用 `gh pr edit <编号> --title "<标题>" --body-file <临时文件>` 更新。

完成后核对 PR 的 `headRefOid` 与本地 HEAD 一致，并返回 PR 链接。
