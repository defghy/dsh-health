# 组件库：antd-mobile

组件库`antd-mobile`用法
请查询：/home/hy911/project/libs/react/ant-design-mobile/docs

在 JSX 中使用 `antd-mobile` 组件时，统一加 `Ant` 前缀，例如 `<AntButton>`、`<AntInput>` 和 `<AntPopup>`。`scripts/vite.client.config.ts` 中的 `AntdMobileResolver` 会自动导入这些组件。

# 代码规范

- 注释：长函数需要给一行简短功能说明注释，中文

# src_host 

## 别名：@host

别名（如 `@host/types`、`@host/medical/queue`、`@host/routes/utils`）

## 目录

Health 插件的 Host 端负责 GitHub 授权与凭据存储、仓库管理、技能模板安装和「健康管理」工作区登记。

```text
src_host/
|-- global.ts                 # 提供 Cordis 上下文访问和初始化回调
|-- api-github.ts             # 对外提供 github 的基础功能：push；pull；commit；...
|-- routes/                   # 供 client 调用的功能接口：github；工作区；
|-- store/                    # 管理 GitHub 凭据和仓库设置的读取、保存与缓存
|-- utils/                    # Host 各模块共用的工具方法
`-- templates/                # 健康管理git项目初始化模板，包含必要的skill
```

# src_client

## 别名：@client
