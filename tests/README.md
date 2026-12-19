## Host 测试

使用 Node.js 24 和 Git。测试在本机运行，无需 GitHub 凭据或模型密钥。

```sh
pnpm test
pnpm test:watch
pnpm exec vitest run tests/medical.test.mjs
```

Host 测试加载仓库根目录的构建产物 `index.js`。修改 `src_host` 后先运行 `pnpm build`，或在另一个终端保持 `pnpm dev` 运行。

从 `tests/fixtures.mjs` 导入 `test`，按需解构测试参数。每轮测试共享一个 Git HTTP 服务和初始仓库模板。各用例独立使用临时目录、可写仓库、凭据和 MSW 处理器。文件之间可并行，同一文件内的 Host 用例共享进程级上下文，保持串行执行。

- `host` 已加载插件，可通过 `host.post()` 调用路由。
- `github` 控制远端故障和授权结果，可通过 `github.remotePath` 检查提交。
- `repository` 已授权并下载仓库。
- `patient` 已选择 Alice，可调用 `patient.upload()` 上传报告。
- `testParsing` 额外启用模拟的 DSH 会话，可用 `dsh` 检查提交的任务或模拟中断。

```js
import { expect } from 'vitest'
import { test } from './fixtures.mjs'

test('上传报告', async ({ patient }) => {
  const result = await patient.upload('report.pdf', 'sample')
  expect(result.ok).toBe(true)
})
```

`tests/plugin.test.mjs` 使用官方 `dsh-loader-smoke` 启动 Cordis Loader，注入测试服务并验证插件路由注册。