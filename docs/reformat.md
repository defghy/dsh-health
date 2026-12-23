看完了 `src_host`，目前 Host 端约 2800 行代码（不含仓库模板）。

**确实存在一些过度防御和过度抽象的代码。** 主要集中在 Git 仓库管理、同步队列、绑定状态校验这几个地方。

按照你项目的 KISS 原则，以及单仓库、固定 `main` 分支的前提，我建议分三类处理。

## 一、可以直接精简，保持现有功能不变

### 1. 删除重复的 Git 提交判断

[repository-sync.ts:177](src_host/utils/repository-sync.ts#L177)

```ts
private async isAncestor(ancestor: string, descendant: string) {
  if (ancestor === descendant) return true
  return isDescendent(...).catch(() => false)
}
```

目前只有两个调用位置，调用之前都已经判断了 `local === tip`。

可以删除：

```ts
if (ancestor === descendant) return true
```

同样，[api-github.ts:190](src_host/api-github.ts#L190) 中的：

```ts
if (candidate === tip) return true
```

也可以删除，唯一调用方已经判断过。

### 2. 删除重复的仓库名称校验

[api-github.ts:133](src_host/api-github.ts#L133)

```ts
export async function getRepository(fullName: string) {
  if (!isFullName(fullName)) throw new RepositoryFailure('repoInvalid')
```

目前所有调用方的 `fullName` 均来自：

```ts
fixedRepositoryName(user.login)
```

而这个函数内部已经执行了 `isFullName()`。

因此可以删除 `getRepository` 中的重复校验。

保留 GitHub 响应和本地持久化数据的校验。

### 3. 删除无用的 Git 推送参数

[api-github.ts:241](src_host/api-github.ts#L241)

目前：

```ts
export async function pushRepository(
  fullName: string,
  localProjectPath: string,
  branch: string,
  ref: string,
  signal: AbortSignal,
  expectedTip: string | null,
)
```

唯一调用位置传入的是：

```ts
await pushRepository(
  fullName,
  localProjectPath,
  branch,
  `refs/heads/${branch}`,
  signal,
  tip,
)
```

函数内部又计算了一次：

```ts
const branchRef = `refs/heads/${branch}`
```

直接删除 `ref` 参数，统一使用：

```ts
ref: branchRef,
remoteRef: branchRef,
```

### 4. 删除 rawDirectory 的可选创建逻辑

[medical/queue.ts:188](src_host/medical/queue.ts#L188)

目前：

```ts
export async function rawDirectory(repository: GitHubRepository, create = false) {
  const path = join(repository.localProjectPath, 'raw')
  if (create) await mkdir(path, { recursive: true })
  try {
    if (!(await lstat(path)).isDirectory()) {
      throw new Error('Invalid Health raw directory')
    }
    return path
  } catch (error) {
    if (!isMissing(error) || create) throw error
    return undefined
  }
}
```

整个项目只有一个调用位置，且始终传入 `true`。

可以直接改为：

```ts
async function rawDirectory(repository: GitHubRepository) {
  const path = join(repository.localProjectPath, 'raw')
  await mkdir(path, { recursive: true })
  if (!(await lstat(path)).isDirectory()) {
    throw new Error('Invalid Health raw directory')
  }
  return path
}
```

删除 `create` 参数、`try/catch` 和不需要的 `export`。

### 5. 删除重复的空数组判断

[repository-sync.ts:72](src_host/utils/repository-sync.ts#L72)

```ts
async enqueueChangedFiles(paths: string[]) {
  if (!paths.length) return
  if ((await this.changes(paths)).length) await this.enqueue()
}
```

目前两个调用位置都依赖 `installSkills()` 的返回结果。

而 [install-skills.ts:14](src_host/templates/install-skills.ts#L14) 中：

```ts
const files = [healthType, ...entries.filter(...)]
```

始终至少包含 `healthType`，安装失败则直接抛出异常。

因此可以删除：

```ts
if (!paths.length) return
```

### 6. 合并重复的类型定义

[store/github.ts:22](src_host/store/github.ts#L22)

```ts
binding: GitHubRepository | null
initializing: {
  fullName: string
  branch: string
  localProjectPath: string
  id: string
} | null
```

两个类型完全相同，直接改为：

```ts
binding: GitHubRepository | null
initializing: GitHubRepository | null
```

### 7. 删除没有必要的导出

以下函数目前都只在各自文件内部使用：

| 文件 | 函数 |
|---|---|
| [binding.ts](src_host/binding.ts#L50) | `validCheckout` |
| [medical/queue.ts](src_host/medical/queue.ts#L188) | `rawDirectory` |

可以去掉 `export`，减少模块对外暴露的 API。

---

## 二、结合单仓库、单分支原则，建议进一步精简

这部分是我认为**最值得重构**的地方。正常业务功能可以保持一致，但需要注意旧数据和接口兼容性。

### 1. 取消动态分支参数传递

当前已经定义了：

[global.ts:7](src_host/global.ts#L7)

```ts
export const REPO_BRANCH = 'main'
```

但是整个 Host 端仍然按支持多分支的方式设计。

例如：

```ts
readBranch(dir, branch)
getRemoteBranchHead(fullName, branch, signal)
pullRepository(fullName, dir, branch, signal)
pushRepository(fullName, dir, branch, ref, signal, tip)
```

建议统一为：

```ts
readBranch(dir)
getRemoteBranchHead(fullName, signal)
pullRepository(fullName, dir, signal)
pushRepository(fullName, dir, signal, tip)
```

内部直接使用：

```ts
export const REPO_BRANCH = 'main'
export const REPO_REF = `refs/heads/${REPO_BRANCH}`
```

涉及文件：

- [api-github.ts](src_host/api-github.ts)
- [binding.ts](src_host/binding.ts)
- [repository-sync.ts](src_host/utils/repository-sync.ts)
- [bind.ts](src_host/routes/github/repo/bind.ts)
- [copy-repo.ts](src_host/templates/copy-repo.ts)
- [types.ts](src_host/types.ts)

对外返回的 `repository.branch` 可以继续保留，避免影响现有接口和测试。

另外，当前 `getBinding()` 实际校验的是：

```ts
branch === binding.branch
```

如果持久化配置和本地仓库都指向其他分支，当前实现仍然会接受。因此统一使用 `main` 之前，需要明确拒绝这类旧绑定。

### 2. 简化同步 Worker 的身份判断

[repository-sync.ts:28](src_host/utils/repository-sync.ts#L28)

```ts
if (
  worker?.repository.id === repository.id &&
  worker.repository.localProjectPath === repository.localProjectPath
) return worker
```

在当前项目中，每次绑定都会生成新的 UUID：

```ts
id: randomUUID()
```

正常生命周期下，一个绑定 ID 对应一个固定目录。

可以简化为：

```ts
if (worker?.repository.id === repository.id) return worker
```

医疗解析 Worker 已经采用这种写法。

### 3. 简化客户端传入的 bindingId 校验

[workspace/state.ts:5](src_host/routes/workspace/state.ts#L5)

```ts
export async function getWorkspaceContext(bindingId?: string) {
  const repository = await getBinding()
  if (!repository || (bindingId !== undefined && repository.id !== bindingId)) {
    return null
  }
```

[sync/index.ts:41](src_host/routes/sync/index.ts#L41) 也存在同样的逻辑。

目前客户端调用这两个接口时均不传递 `bindingId`，按照项目约定可以简化为：

```ts
const repository = await getBinding()
if (!repository) return null
```

不过，现有测试 [host.test.mjs:72](tests/host.test.mjs#L72) 明确验证了旧 `bindingId` 会被拒绝。

**如果严格要求现有接口行为完全不变，这部分先保留。**

### 4. 减少仓库名称参数的层层传递

当前创建仓库的调用链：

```text
runRepositoryAction
  → fixedRepositoryName
  → createRepository
  → matchesRepositoryName
  → bindRepository
  → getRepository
```

实际上仓库名称始终为：

```ts
`${user.login}/health`
```

长期建议由 Host 统一决定仓库名称，客户端只发送操作：

```ts
{ action: 'create' }
{ action: 'download' }
{ action: 'find' }
```

这样可以进一步精简：

- [repo/create.ts](src_host/routes/github/repo/create.ts)
- [repo/download.ts](src_host/routes/github/repo/download.ts)
- [repo/utils.ts](src_host/routes/github/repo/utils.ts)
- `RepositoryRequest` 类型

但这涉及请求协议和错误处理变化，建议单独处理。

---

## 三、看起来很复杂，但不建议直接删除

以下代码虽然有较多防御性判断，但解决的问题在单仓库场景下仍然存在。

| 代码 | 作用 | 建议 |
|---|---|---|
| [normalizeManagedDirectory](src_host/binding.ts#L38) | 防止清理仓库时误删其他目录 | 保留 |
| [validCheckout](src_host/binding.ts#L50) | 防止操作错误的 Git 仓库 | 保留 |
| [prepare](src_host/utils/repository-sync.ts#L162) 中的分支检查 | 防止用户手动切换分支后错误提交 | 保留 |
| [onPrePush](src_host/api-github.ts#L253) | 防止检查后远端发生变化 | 保留 |
| [writeAtomic](src_host/store/repository.ts#L16) | 防止写入中断导致 JSON 损坏 | 保留 |
| [validateMedicalQueue](src_host/medical/queue.ts#L66) | 校验持久化解析队列 | 保留 |
| [journal.ts](src_host/routes/patients/journal.ts) | 患者数据写入中断恢复 | 保留 |
| [withMedicalQueuePaused](src_host/medical/worker.ts) | 防止删除患者时解析任务仍在写入 | 保留 |
| [retryCleanup](src_host/binding.ts#L102) | 处理解绑时清理失败 | 保留 |
| [sync/index.ts](src_host/routes/sync/index.ts#L19) 中的二次绑定检查 | 防止网络请求期间发生解绑、重新绑定 | 保留 |

特别是 `bindingId`，我建议保留其在 Host 内部的使用。

即使同一时间只有一个仓库，仍然可能发生：

```text
绑定仓库 A
  → 启动异步解析任务
  → 解绑仓库 A
  → 重新绑定仓库 A
  → 旧解析任务返回结果
```

此时两次绑定的仓库名称和分支完全相同，仍然需要通过 `bindingId` 区分两次绑定。

---

## 四、额外发现一个值得优先处理的问题

[bind.ts:86](src_host/routes/github/repo/bind.ts#L86)

```ts
async function clearCheckoutDirectories(root: string) {
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  await Promise.allSettled(entries.filter(entry => entry.isDirectory())
    .map(entry => rm(join(root, entry.name), {
      recursive: true,
      force: true,
    })))
}
```

这里会删除 `~/.dsh/health_repo` 下的**所有子目录**，包括：

```text
health_repo/
├── health_2612221000/
├── .state/
└── 其他手动创建的目录/
```

而且 `Promise.allSettled` 的结果没有检查，删除失败也会继续绑定。

相比其他地方大量的路径防御逻辑，这里反而缺少必要的限制。建议后续单独调整，只清理明确属于插件管理的目录。

---

## 我的建议

按优先级分三步：

| 优先级 | 内容 | 是否改变现有行为 |
|---|---|---|
| P0 | 第一部分的重复判断、无用参数、重复类型 | 否 |
| P1 | 统一固定 `main`，简化 Git API 和 Worker | 需要兼容旧绑定 |
| P2 | 移除客户端仓库名称和可选 `bindingId` 参数 | 涉及接口兼容性 |

我最推荐先做 **P0 + P1**。其中固定分支的重构收益最大，可以让整个 Host 的 Git 操作逻辑更符合项目实际场景。

本次仅进行了源码和测试用例审查，没有修改代码，也没有运行测试。