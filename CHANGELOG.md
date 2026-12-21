# 更新日志

## v0.1.5 仓库同步免装 Git，Windows 桌面端优先使用内置 Node.js 和 pnpm（feature/202612_opt）

- 健康仓库同步不再依赖系统安装的 Git 命令行工具。
- Windows 桌面端安装依赖时优先使用内置的 Node.js 和 pnpm，找不到时回退到系统 pnpm。
- 打包产物统一命名为 `yuhufe-dsh-health.tgz`。

## v0.1.4 新增 MIT 许可证（feature/202612_opt）

- 新增 MIT 许可证。

## v0.1.3 自动拉取 GitHub 更新，优化 PDF 归档和报告日期筛选（feature/202612_opt）

- 每分钟检查 GitHub 更新并尝试拉取。
- 归档 PDF 前按页提取文字和图片，归档成功后清理缓存。
- 报告可按日期范围筛选，也可查看无日期的报告。
- 绑定健康仓库时自动安装依赖。
