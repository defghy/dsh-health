---
name: pub-dshgo
description: 当用户说「发布dshgo」或要求将 Health 插件版本同步到 DSH Go 市场时使用。经确认后提交市场升级 PR，也可按用户要求更新已有市场 PR。
---

# 发布 Health 到 DSH Go 市场

市场仓库为 `ccch1mneyyy/dsh-go-market`，本地目录为 `/home/hy911/project/tools/dsh-go-market`，条目为 `plugins/@yuhufe__dsh-health.json`。仅在市场仓库提交该文件。GitHub 操作统一使用 `gh`，不自行合并 PR。

## 核实版本和发布记录

1. 从 Health 根目录的 `package.json` 读取包名和目标版本。用 `npm view @yuhufe/dsh-health@<版本> version --registry=https://registry.npmjs.org` 核实已公开发布的精确版本。
2. 用 `gh api` 读取市场 `main` 的条目、README 和 `.github/PULL_REQUEST_TEMPLATE.md`。升级前版本以上游为准。保持原包名，不降级。
3. 用 `gh pr list` 查找该插件的开放升级 PR，包括机器人提交的 PR。已有同版本 PR 时优先复用，核对作者、分支和实际差异，避免重复提交。仅按要求修改已有 PR 文案时，保留机器人生成的内容，用 `gh pr edit` 更新并回读，无需提交或推送。

## 编写 PR

按最新市场模板拟定标题和正文，仅勾选已核实的项目。正文包含以下内容。

- 插件用途、适配的主机模式和本次实际改动，包括版本、功能及简介变化。
- [npm 发布记录](https://www.npmjs.com/package/@yuhufe/dsh-health/v/<版本>)，将占位符替换为精确版本。附经 `gh` 核实的原项目 Release 或版本提交链接。
- 对比上游版本与目标版本的源码和包配置，说明网络、安装脚本、命令执行、密钥、系统提示词及会话权限变化。区分新增和沿用的能力，如涉及模型中转站，说明与运营方的关系。

## 提交升级

1. 展示完整标题和正文，询问「是否按以上内容更新市场插件版本、提交并推送改动，然后创建或更新市场 PR？」用户明确同意后执行。
2. 进入市场仓库，在当前分支执行 `git fetch upstream main && git merge upstream/main`。仅更新条目的 `version` 和用户指定的其他字段。执行 `node scripts/check.mjs plugins/@yuhufe__dsh-health.json`，检查通过后再提交。
3. 仅提交该文件，用 `git diff upstream/main...HEAD` 核对完整差异，确认只涉及该条目，再执行 `git push origin HEAD`。新推送会使已有批准失效。
4. 新建时使用 `gh pr create -R ccch1mneyyy/dsh-go-market --base main --head "defghy:$(git branch --show-current)" --title "<标题>" --body-file <正文文件>`。更新已有 PR 时使用 `gh pr edit`。若因 Projects (classic) 报错，改用 `gh api -X PATCH repos/ccch1mneyyy/dsh-go-market/pulls/<编号> -F body=@<正文文件>` 更新正文。
5. 用 `gh pr view` 和 `gh pr checks` 核验，返回 PR 链接、检查及审核状态。市场要求 `market/catalog` 通过并由 CODEOWNER 批准，合并后还需等待市场同步。
