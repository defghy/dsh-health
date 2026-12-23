# Host 端代码精简

只删除当前调用链中重复的校验、永远不会执行的分支和多余的内部声明。保持现有功能、请求与响应格式、错误处理和旧绑定行为不变。

## 删除冗余的防御性代码

### 删除 rawDirectory 中不会执行的分支

[rawDirectory](../src_host/medical/queue.ts#L181) 仅由同文件的 [saveMedicalFile](../src_host/medical/queue.ts#L195) 调用，且始终传入 `true`。因此每次都会执行 `mkdir`，捕获的异常也都会原样抛出，永远不会返回 `undefined`。

去掉 `export`、`create` 参数和 `try/catch`，调用处改为 `await rawDirectory(repository)`。保留目录类型检查和原有错误信息。

```ts
async function rawDirectory(repository: GitHubRepository) {
  const path = join(repository.localProjectPath, 'raw')
  await mkdir(path, { recursive: true })
  if (!(await lstat(path)).isDirectory()) throw new Error('Invalid Health raw directory')
  return path
}
```

## 其他不影响功能的精简

- [pushRepository](../src_host/api-github.ts#L229) 的[唯一调用方](../src_host/utils/repository-sync.ts#L102)传入的 `ref` 与函数内部的 `branchRef` 相同。删除 `ref` 形参和对应实参，给 `gitPush` 的 `ref` 和 `remoteRef` 都传入 `branchRef`。
- [GitHub 设置](../src_host/store/github.ts#L22)中的 `initializing` 与 `binding` 字段类型相同，统一复用 [GitHubRepository](../src_host/types.ts#L40)，写为 `initializing: GitHubRepository | null`。
- [validCheckout](../src_host/binding.ts#L50) 仅由同文件的 `getBinding` 调用，去掉 `export`，保留函数内的全部检查。
