`src_host/medical` 是整个 Health 项目的**医疗资料解析任务调度模块**。

它负责管理上传后的医疗文件、维护解析队列、启动 DSH Agent 会话、跟踪解析进度，以及在程序重启后恢复任务。

真正读取图片、PDF、提取医疗数据的工作，交给 `health-parse-files` 技能完成。

## 一、整体架构

这个目录只有两个文件，共 468 行代码。

| 文件 | 行数 | 职责 |
|---|---:|---|
| [queue.ts](src_host/medical/queue.ts) | 212 | 管理文件、队列数据、状态持久化 |
| [worker.ts](src_host/medical/worker.ts) | 256 | 消费队列、调度 Agent、恢复任务 |

可以把它理解为 Node.js 实现的一个轻量级持久化任务队列。

- `queue.ts` 相当于任务数据库。
- `worker.ts` 相当于后台任务消费者。
- DSH Agent 相当于任务执行器。

整体流程如下。

```mermaid
flowchart TD
    A[客户端上传医疗文件] --> B[上传接口]
    B --> C[校验文件、计算 MD5、去重]
    C --> D[保存原件到 raw/]
    D --> E[queue.ts 登记排队状态]
    E --> F[唤醒 worker.ts]
    F --> G{是否存在未结束批次}
    G -->|是| H[恢复或等待已有会话]
    G -->|否| I[取出最多 50 个文件]
    I --> J[创建 DSH 会话]
    J --> K[执行 health-parse-files 技能]
    K --> L[解析资料并写入患者档案]
    L --> H
    H --> M[记录批次结束状态]
    M --> N[触发 Git 同步并归档会话]
    N --> O{还有待处理文件?}
    O -->|是| F
    O -->|否| P[等待下一次唤醒]
```

## 二、queue.ts — 队列和数据管理

[查看源码](src_host/medical/queue.ts)

### 1. 核心数据结构

首先需要理解两个概念。

- **File（文件）**，用户上传的一份医疗资料。
- **Batch（批次）**，一次交给 Agent 处理的一组文件。

一个批次对应一个 DSH 会话，可以包含多个文件。

```ts
export interface MedicalQueue {
  version: 1
  files: MedicalFile[]
  batches: MedicalBatch[]
  pendingRawFiles?: Record<string, MedicalFileState>
}
```

其中批次的数据结构如下。

```ts
export interface MedicalBatch {
  id: string
  bindingId: string
  files: string[]
  patient: Patient
  sessionId: string
  requestId: string
  state: MedicalBatchState
  terminal?: 'completed' | 'interrupted'
}
```

| 字段 | 含义 |
|---|---|
| `id` | 批次唯一标识 |
| `bindingId` | 所属仓库绑定 ID |
| `files` | 本批次需要解析的文件名列表 |
| `patient` | 创建批次时选中的患者 |
| `sessionId` | DSH 会话 ID |
| `requestId` | 提交给 Agent 的请求 ID |
| `state` | 批次执行状态 |
| `terminal` | 兼容旧队列的会话结束结果 |

### 2. 两套状态系统

这是理解整个模块最重要的地方。

**文件状态**

```mermaid
stateDiagram-v2
    [*] --> queued: 上传成功
    queued --> parsing: 开始解析
    parsing --> succeeded: 解析成功
    parsing --> failed: 解析失败
    failed --> queued: 重新上传
```

**批次状态**

```mermaid
stateDiagram-v2
    [*] --> starting: 创建批次
    starting --> running: 会话接收请求
    running --> completed: 会话正常结束
    running --> interrupted: 会话中断
    starting --> interrupted: 启动失败
```

这两套状态分别描述文件处理结果和 Agent 会话执行情况。

例如一个批次包含 10 个文件，Agent 成功解析了 8 个，另外 2 个无法识别，但正常完成了整个任务。

最终状态可以是：

```ts
// 批次状态
state = 'completed'

// 文件状态统计
{
  succeeded: 8,
  failed: 2
}
```

**批次完成不代表所有文件解析成功。**

### 3. 为什么需要两个 JSON 文件

模块涉及两份不同的持久化数据。

```text
~/.dsh/health_repo/
├── .state/
│   └── <bindingId>/
│       └── parse.json        # Host 本地任务队列
│
└── <仓库目录>/
    ├── rawfiles.json         # 文件解析状态
    ├── raw/                  # 待解析原件
    └── users/                # 解析后的患者资料
```

具体路径生成逻辑见 [paths.ts](src_host/utils/paths.ts#L18)。

| 对比项 | `parse.json` | `rawfiles.json` |
|---|---|---|
| 所在位置 | 仓库外 | 仓库内 |
| Git 同步 | 否 | 是 |
| 维护方 | Host | Host 和解析技能 |
| 文件排队信息 | 有 | 有 |
| Agent 会话信息 | 有 | 无 |
| 批次历史 | 有 | 无 |
| 解析失败原因 | 无 | 有 |
| 主要用途 | 调度和恢复任务 | 记录文件处理结果 |

例如上传了一份 `血常规.jpg`，简化后的 `parse.json` 可能如下。

```json
{
  "version": 1,
  "files": [
    {
      "originalName": "血常规.jpg",
      "savedName": "血常规_abc123.jpg",
      "sequence": 1,
      "state": "parsing",
      "batchId": "batch-001"
    }
  ],
  "batches": [
    {
      "id": "batch-001",
      "bindingId": "repo-001",
      "files": ["血常规_abc123.jpg"],
      "patient": {
        "key": "zhangsan",
        "name": "张三"
      },
      "sessionId": "session-001",
      "requestId": "request-001",
      "state": "running"
    }
  ]
}
```

对应的 `rawfiles.json` 为：

```json
{
  "血常规_abc123.jpg": {
    "state": "parsing",
    "exifCreateDate": "2026-01-01 12:00:00"
  }
}
```

解析技能完成处理后，会更新 `rawfiles.json` 中的文件状态。

### 4. 文件命名和去重

[medicalFileName()](src_host/medical/queue.ts#L55)

核心逻辑非常简单。

```ts
const md5 = createHash('md5').update(contents).digest('hex')
const savedName = `${stem}_${md5}${extension}`
```

例如：

```text
血常规.jpg
    ↓
血常规_a1b2c3d4...jpg
```

这样可以区分同名但内容不同的文件。

| 上传情况 | 保存文件名是否相同 |
|---|---|
| 文件名相同，内容相同 | 相同 |
| 文件名相同，内容不同 | 不同 |
| 文件名不同，内容相同 | 不同 |

因此当前去重规则是**文件名 + 文件内容**。

实际判断是否允许重复上传的逻辑在 [upload/utils.ts](src_host/routes/medical/upload/utils.ts#L46) 中，允许重新提交解析失败的文件。

### 5. pendingRawFiles 是干什么的

[saveMedicalQueue()](src_host/medical/queue.ts#L159) 和 [publishRawFiles()](src_host/medical/queue.ts#L167)

这是为了处理两个 JSON 文件写入过程中程序突然退出的问题。

假设需要将某个文件状态更新为 `parsing`，代码执行顺序如下。

```text
① 修改内存中的 queue
        ↓
② 将待更新状态记录到 pendingRawFiles
        ↓
③ 写入 parse.json
        ↓
④ 写入 rawfiles.json
        ↓
⑤ 登记 Git 同步任务
        ↓
⑥ 删除 pendingRawFiles
        ↓
⑦ 再次写入 parse.json
```

如果程序在第③步之后突然退出，磁盘中仍然保留着：

```json
{
  "pendingRawFiles": {
    "血常规_abc123.jpg": "parsing"
  }
}
```

下次执行 `readMedicalState()` 时，就会补做未完成的索引写入。

可以将其理解为一个简单的**写入日志和故障恢复机制**。

另外，`applyPending()` 会保护已有的成功状态，避免 Host 用旧的排队状态覆盖 Agent 已经写入的解析结果。

### 6. 其他主要函数

| 函数 | 功能 |
|---|---|
| `activeMedicalBatch()` | 查找正在启动或执行的批次 |
| `safeName()` | 校验文件名是否合法，兼顾 Windows |
| `validateMedicalQueue()` | 校验磁盘中的队列数据结构 |
| `readMedicalQueue()` | 读取本地队列 |
| `readMedicalSnapshot()` | 只读查询状态，供客户端展示 |
| `readMedicalState()` | 读取状态并修复缺失或中断的索引 |
| `saveMedicalQueue()` | 保存队列及待更新的文件状态 |
| `rawDirectory()` | 获取或创建原件目录 |
| `saveMedicalFile()` | 保存上传原件，处理文件冲突及中断上传 |

其中 `saveMedicalFile()` 先写临时文件，再通过 Node.js 的 `link()` 创建硬链接，避免直接覆盖已有文件。

---

## 三、worker.ts — 后台任务调度

[查看源码](src_host/medical/worker.ts)

这个文件是整个模块的核心。

### 1. 单例 Worker

```ts
let worker: MedicalWorker | undefined
let retiring: Promise<void> | undefined
```

因为项目同一时间只绑定一个仓库，所以整个 Host 同一时间只需要一个当前 Worker。

对外提供三个主要方法。

```ts
wakeMedicalQueue(repository)   // 唤醒
stopMedicalQueue(bindingId)    // 停止
withMedicalQueuePaused(...)    // 暂停并执行业务操作
```

这里的 Worker 是一个普通的 TypeScript 类，通过 Promise 和异步循环执行任务，没有使用 Node.js 的 `worker_threads`。

### 2. 什么情况下会唤醒 Worker

从项目其他文件的调用关系来看，主要包括以下场景。

| 场景 | 调用位置 |
|---|---|
| Host 启动 | [index.ts](src_host/index.ts) |
| 上传医疗文件 | [upload/utils.ts](src_host/routes/medical/upload/utils.ts) |
| 选择患者 | [select.ts](src_host/routes/patients/select.ts) |
| 绑定仓库 | [bind.ts](src_host/routes/github/repo/bind.ts) |
| GitHub 授权 | [auth/index.ts](src_host/routes/github/auth/index.ts) |

这些地方最终都会调用：

```ts
wakeMedicalQueue(repository)
```

### 3. wake 和 drain 的工作原理

[worker.ts 第 109 行](src_host/medical/worker.ts#L109)

```ts
wake() {
  this.requested = true
  if (this.work || this.lifetime.signal.aborted) return

  this.work = this.drain().finally(() => {
    this.work = undefined
    if (this.requested && !this.lifetime.signal.aborted) {
      this.wake()
    }
  })
}
```

这里主要通过两个变量控制任务执行。

```ts
requested // 是否需要继续检查队列
work      // 当前是否存在运行中的异步任务
```

假设用户连续上传了 10 次文件，调用了 10 次 `wake()`，也只会启动一个 `drain()` 消费循环。

`drain()` 的核心逻辑可以简化为：

```ts
while (this.requested && !已停止) {
  this.requested = false

  try {
    if (await this.advance()) {
      this.requested = true
    }
  } catch {
    await delay(1000)
    this.requested = true
  }
}
```

也就是说：

- 有任务就继续处理。
- 没有任务就退出循环。
- 新文件上传后再次唤醒。
- 调度过程中出现异常，等待 1 秒后重试。

正常空闲时不会一直轮询。

### 4. advance() — 取出下一批任务

[worker.ts 第 137 行](src_host/medical/worker.ts#L137)

这是最值得仔细阅读的函数。

首先检查当前是否已经有正在执行的批次。

```ts
const active = activeMedicalBatch(queue, this.repository.id)

if (active || this.pauses) return active
```

如果存在，就优先处理已有批次，避免重复启动 Agent 会话。

如果不存在，则取出待解析文件。

```ts
const pending = queue.files
  .filter(file =>
    file.state === 'queued'
    && state.rawFiles[file.savedName]?.state !== 'succeeded'
  )
  .slice(0, 50)
```

**每个批次最多处理 50 个文件，并且批次之间串行执行。**

假设一次上传 120 个文件。

```text
第一个批次    50 个文件    DSH 会话 A
                  ↓
第二个批次    50 个文件    DSH 会话 B
                  ↓
第三个批次    20 个文件    DSH 会话 C
```

然后读取当前患者，创建批次。

```ts
const next: MedicalBatch = {
  id: randomUUID(),
  bindingId: this.repository.id,
  files: pending.map(file => file.savedName),
  patient,
  sessionId: randomUUID(),
  requestId: randomUUID(),
  state: 'starting',
}
```

将文件状态修改为解析中。

```ts
for (const file of pending) {
  file.state = 'parsing'
  file.batchId = next.id
}
```

最后先保存队列，再调用 `runSession()`。

这样的顺序保证了即使创建 Agent 会话期间程序退出，下次启动也能找到对应的批次记录。

### 5. runSession() — 调度 DSH Agent

[worker.ts 第 186 行](src_host/medical/worker.ts#L186)

这是整个目录中逻辑最复杂的函数。

实际的 DSH API 调用封装在 [dsh-session.ts](src_host/logic/dsh-session.ts) 中。

新建任务的流程可以概括为：

```ts
// 创建会话
await createMedicalSession(...)

// 提交解析任务
await submitMedicalPrompt(...)

// 更新批次状态
await this.updateBatch(batch, record => {
  record.state = 'running'
})
```

Agent 最终收到的提示词类似于：

```text
/health-parse-files {
  "files": [
    "血常规_abc123.jpg",
    "肝功能_def456.pdf"
  ],
  "currPatientKey": "zhangsan",
  "currPatientName": "张三"
}
```

之后由 [health-parse-files 技能](src_host/templates/repo/.agents/skills/health-parse-files/SKILL.md) 负责识别、提取、归档和更新文件解析结果。

创建会话时还进行了几个配置。

- 工作目录设置为当前健康仓库。
- DeepSeek 模型的推理强度设置为 `low`。
- 会话权限设置为 `danger-full-access`。
- 会话标题设置为 `资料解析json - 张三（2份）`。

### 6. 为什么 runSession() 写得这么复杂

因为它还负责处理**已有会话恢复和执行状态判断**。

比如程序重启时，可能遇到以下情况。

| 当前情况 | 处理方式 |
|---|---|
| Agent 仍在运行 | 等待 Agent 空闲 |
| 主 Agent 已完成，子 Agent 仍在运行 | 等待子任务结束 |
| 会话已正常完成 | 返回 `completed` |
| 会话已中断 | 返回 `interrupted` |
| 请求已提交，但没有正常结束记录且已空闲 | 判断为中断 |
| 批次已创建，请求尚未被接收 | 尝试创建会话并提交请求 |

其中判断请求是否已经提交，主要依赖：

```ts
observeMedicalSession(...)
```

这个函数会读取 DSH 会话事件记录，通过 `requestId` 匹配对应的请求，再通过 `turn/end` 事件判断任务是否正常完成。

这样可以降低程序重启后重复提交解析任务的风险。

### 7. settle() — 批次收尾

[worker.ts 第 234 行](src_host/medical/worker.ts#L234)

核心代码如下。

```ts
current.state = outcome
delete current.terminal

await saveMedicalQueue(this.repository, state)
await sync(this.repository)
```

完成后还会调用：

```ts
await archiveMedicalSession(this.ctx, batch)
```

主要做三件事。

1. 将批次标记为 `completed` 或 `interrupted`。
2. 登记 Git 同步任务。
3. 归档 DSH 会话。

然后 Worker 继续检查是否存在下一批文件。

这里的 `sync()` 只是将同步请求加入后台同步队列，具体实现见 [repository-sync.ts](src_host/utils/repository-sync.ts#L17)。

---

## 四、暂停、停止与并发控制

这部分代码主要是为了避免解析过程中修改仓库绑定或患者资料产生冲突。

### repoQueue

代码中反复出现：

```ts
await repoQueue.add(async () => {
  // 读取或修改仓库数据
})
```

可以将它理解为仓库操作的互斥锁。

上传文件、创建批次、保存队列等操作需要串行执行，避免多个异步函数同时读写同一份 JSON 数据。

而耗时较长的 Agent 解析和等待过程放在锁外执行，这样解析期间仍然可以继续上传资料。

### withMedicalQueuePaused()

[worker.ts 第 42 行](src_host/medical/worker.ts#L42)

主要用于患者管理、解除仓库绑定、断开 GitHub 授权等操作。

执行顺序如下。

```text
获取仓库锁
    ↓
准备业务操作
    ↓
暂停 Worker
    ↓
释放仓库锁
    ↓
等待当前解析任务停止并完成收尾
    ↓
重新获取仓库锁
    ↓
检查仓库绑定是否改变
    ↓
执行业务操作
    ↓
恢复 Worker
```

注意，这里的暂停可能会调用：

```ts
agent.cancel({ kind: 'user' })
```

因此正在运行的解析会话可能被取消。

### stopMedicalQueue()

停止整个 Worker 的生命周期。

```ts
this.lifetime.abort()
```

另外通过 `retiring` 保存旧 Worker 的退出 Promise，新 Worker 会等待旧 Worker 退出后再开始运行，避免两个 Worker 的调度循环同时执行。

---

## 五、目前代码中值得注意的几个地方

阅读完调用链后，我认为有以下几个地方值得你关注。

### 1. 文件状态和批次状态可能不一致

`settle()` 只更新批次状态，没有更新 `queue.files` 中的文件状态。

因此可能出现：

```ts
// parse.json
file.state = 'parsing'
batch.state = 'completed'

// rawfiles.json
file.state = 'succeeded'
```

当前客户端通过 [status.ts](src_host/routes/medical/status.ts) 读取合并后的 `rawFiles` 统计文件状态，所以正常解析成功时可以正确展示。

但如果 Agent 中断，而且没有更新 `rawfiles.json`，文件就可能一直显示为 `parsing`。

### 2. 中断的任务没有自动重新入队

Worker 只会选取：

```ts
file.state === 'queued'
```

批次中断后，原文件仍可能是 `parsing`，不会自动进入下一批处理。

当前上传接口允许不属于活动批次、尚未成功的这类文件重新提交。

### 3. 患者是在创建批次时确定的

```ts
const patient = selectedPatient(...)
```

这段代码位于 `advance()` 中。

文件入队时虽然要求已经选择患者，但文件记录本身没有保存患者信息。

如果用户上传了 120 份文件，在第一批处理期间切换患者，后续批次可能使用新选择的患者作为解析参数。

### 4. 异常重试没有记录错误信息

```ts
catch {
  if (this.lifetime.signal.aborted) return

  await delay(1000, ...)
  this.requested = true
}
```

如果队列 JSON 损坏，或者持续出现磁盘读写异常，就可能每秒重试一次，并且这里没有输出错误日志，排查起来比较困难。

### 5. 队列历史会持续增长

当前这两个文件里没有看到清理历史批次和已完成文件记录的逻辑。

随着上传资料越来越多，`parse.json` 会逐渐增大，而每次保存都需要重新序列化整个队列。

---

## 六、总结

整个医疗资料解析功能可以分成四层。

| 层级 | 模块 | 职责 |
|---|---|---|
| 接口层 | `routes/medical` | 接收上传、去重、查询状态 |
| 数据层 | `medical/queue.ts` | 保存原件、维护队列、持久化状态 |
| 调度层 | `medical/worker.ts` | 分批处理、控制并发、恢复任务 |
| 执行层 | `logic/dsh-session.ts` + `health-parse-files` | 调用 AI、解析资料、归档数据 |

如果你想快速掌握这套代码，建议按照下面的顺序阅读：

1. [uploadMedicalFiles()](src_host/routes/medical/upload/utils.ts#L111) —— 文件如何入队。
2. [advance()](src_host/medical/worker.ts#L137) —— 如何消费队列。
3. [submitMedicalPrompt()](src_host/logic/dsh-session.ts#L66) —— 如何提交 AI 任务。
4. [runSession()](src_host/medical/worker.ts#L186) —— 如何跟踪和恢复任务。
5. [saveMedicalQueue()](src_host/medical/queue.ts#L159) —— 如何保证数据持久化。

**整个模块的核心业务其实很简单，就是上传、排队、分批、调用 AI、保存结果。大部分代码复杂度都来自程序意外退出后的恢复、并发控制，以及 Host 和 Agent 之间的状态协调。**