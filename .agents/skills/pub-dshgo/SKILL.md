---
name: pub-dshgo
description: 当用户说「发布dshgo」或要求将 Health 插件版本同步到 DSH Go 市场时使用。经确认后提交市场升级 PR。
---

# 发布 Health 到 DSH Go 市场

仅在市场仓库提交改动。GitHub 操作统一使用 `gh`，不擅自合并 PR。

1. 读取 Health 项目根目录 `package.json` 的 `version`，据此拟定市场升级 PR 的标题和正文。
2. 展示完整标题和正文，询问「是否按以上内容更新市场插件版本、提交并推送改动，然后创建市场 PR？」用户明确同意后再执行后续步骤。
3. 进入 `/home/hy911/project/tools/dsh-go-market`，将 `plugins/@yuhufe__dsh-health.json` 的 `version` 更新为该版本号，仅提交这个文件。
4. 在市场仓库当前分支执行 `git fetch upstream main && git merge upstream/main`，然后用 `git push origin HEAD` 推送当前分支。用 `gh pr create -R ccch1mneyyy/dsh-go-market --base main --head "defghy:$(git branch --show-current)"` 提交已确认的市场 PR。

返回市场 PR 链接。
