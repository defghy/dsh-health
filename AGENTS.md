# 组件库：antd-mobile

当前项目唯一组件库`antd-mobile`，用法如下
请查询：/home/hy911/project/libs/react/ant-design-mobile/docs

使用 `antd-mobile` 组件时，统一加 `Ant` 前缀，例如 `<AntButton>`、`<AntInput>` 和 `<AntPopup>`。`scripts/vite.client.config.ts` 中的 `AntdMobileResolver` 会自动导入这些组件。

# 代码规范

- 注释：长函数需要给一行简短功能说明注释，中文
- 本项目遵循 KISS 和 DRY 原则，代码尽量简单直接，避免重复。

## KISS 原则

- 优先使用组件库原生 API，避免不必要的二次封装。
- 不为尚未出现的需求提前设计。
- 不主动增加防御性逻辑、状态管理和边界处理。
- 在满足当前业务需求的前提下，优先选择代码量更少、逻辑更直接的实现。
- 只有一处使用且逻辑简单的代码，优先在调用处直接写。

## DRY 原则

- 同一业务规则只在一处维护。多处使用时，优先复用已有方法或配置。
- 判断是否需要提取公共逻辑时，看业务规则变化时是否需要同步修改多处。仅写法相似、业务含义不同的代码保持独立。

## 单仓库绑定原则

- Health 同一时间只绑定一个 Git 仓库。只操作一个分支：main。业务接口默认操作当前绑定的仓库和分支。
- Host 通过 `@host/binding` 的 `getBinding()` 获取当前仓库。客户端无需在组件间传递 `bindingId` 或在请求中携带它来指定仓库。

# src_host 

## 别名：@host

别名（如 `@host/types`、`@host/medical/queue`、`@host/routes/utils`）

`src_host` 内部跨目录引用统一用 `@host/*`，同目录模块用 `./xxx`；`src_client` 引用 Host 端模块或类型也用 `@host/*`。`src_host/templates/repo/types/health.ts` 经 `src_host/types.ts` 转出（`export type { Patient }`），其他文件从 `@host/types` 引用。

## 目录

Health 插件的 Host 端负责 GitHub 授权与凭据存储、仓库管理、技能模板安装和「健康管理」工作区登记。

```text
src_host/
├── global.ts       # 提供 Cordis 上下文访问和初始化回调
├── api-github.ts   # 封装 GitHub 仓库操作，如提交、拉取和推送
├── common/         # Node 和 Web 共用的工具，两端统一从 @host/common 引用
├── routes/         # 提供客户端调用的 GitHub 和工作区接口
├── store/          # 管理 GitHub 凭据和仓库设置的读取、保存与缓存
├── utils/          # Host 各模块共用的工具方法
└── templates/      # 健康管理项目的初始化模板
    ├── copy-repo.ts          # 初始化空仓库
    ├── install-skills.ts     # 绑定仓库和启动时安装或更新技能及类型
    └── repo/                 # 与目标仓库保持相同的目录结构
        ├── types/health.ts   # Host 和技能共用的健康数据类型
        └── .agents/skills/   # 项目级技能及其脚本和参考资料
```

# src_client

## 别名：@client

别名（如 `@client/components/Controls`、`@client/store/github`）

`src_client` 内部跨目录引用统一用 `@client/*`，同目录模块用 `./xxx`；引用 Host 端模块或类型用 `@host/*`。

# health项目

## 目录

请查看 "src_host/templates/repo/docs/health_repo_catalog.md"
