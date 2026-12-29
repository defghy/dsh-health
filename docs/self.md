# 自述录入方案（DSH 原生会话）

点击「自述」时，App 打开标题为「自述 - 张三」的弹窗，并创建独立的 DSH 会话。**标题下方全部由 DSH 原生会话渲染。** App 不插入示例、问候或其他提示，不干预消息列表、输入框和后续发送流程。

## 会话流程

1. 每次打开弹窗都新建会话，以打开时选中的患者为默认患者。
2. Host 在新会话中自动发送一次纯文本用户消息，格式为 `/health-self-input <患者姓名> <患者key>`。例如患者姓名为张三、key 为 abc123 时，整条消息为：

   ```text
   /health-self-input 张三 abc123
   ```

   姓名可以包含空格，最后一项是患者 key。指令在原生消息列表中正常显示，输入框不预填草稿。重新订阅同一会话时不重复发送。
3. Agent 根据技能问候并引导用户录入。用户可以继续描述、补充、纠正或回答追问。后续消息沿用会话上下文，App 不追加指令，也不保证每轮重新加载技能。
4. 关闭弹窗只释放客户端订阅，正在执行的 Agent 继续运行。会话保留在 DSH 历史列表中，不自动归档。下次点击「自述」另建会话。

## 接入方式

### Host 按业务创建会话

[dsh-session.ts](../src_host/logic/dsh-session.ts) 已提取公共的 `SessionKit`。保留报告解析专用的 `medReportSessionKit`，自述由同一文件的 `selfSessionKit.start` 负责，两者分别调用 `SessionKit.create` 和 `SessionKit.prompt`。自述只需创建会话和发送首条指令，无需构造 `MedicalBatch`。

| 项目 | 自述 | 报告解析 |
| --- | --- | --- |
| 入口 | 点击「自述」时由 Host 新建 | [解析任务](../src_host/medical/worker.ts)按批次创建，点击列表项打开已有会话 |
| DSH 会话标题 | 自述 - 张三 | 资料解析json - 张三（2份） |
| 权限 | `workspace-write` | `danger-full-access` |
| 首条指令 | `/health-self-input 张三 abc123` | `/health-parse-files` 加患者和文件信息的 JSON |
| 生命周期 | 保留在 DSH 历史中 | 由解析队列跟踪，批次结束后归档 |

[medical 路由](../src_host/routes/medical/index.ts)通过 `POST /api/dsh-health/medical?action=start-self` 启动自述会话，请求体为 `{ "patientKey": "abc123" }`。每次点击只调用一次，流程如下。

1. 通过 `getBinding()` 获取当前仓库，以 `localProjectPath` 为 `cwd`。沿用[解析状态接口](../src_host/routes/medical/status.ts)读取当前患者的逻辑，核对客户端点击时的患者 key。若患者已切换，提示刷新后重试。标题和指令使用同一份患者姓名和 key。
2. 用 `randomUUID()` 分别生成 `sessionId` 和首条消息的 `requestId`。调用 `SessionKit.create(ctx, { cwd, sessionId, title, configure })`，在 `configure` 中设置自述权限。复用报告解析的模型设置逻辑，仅将本次会话的 DeepSeek 模型的 `reasoningEffort` 设为 `low`，其他模型沿用默认配置。
3. 使用创建结果中的 `sessionId`，调用 `SessionKit.prompt(ctx, { sessionId, requestId }, text, signal)`。首条消息提交成功后即返回 `sessionId` 和弹窗标题，无需等待 Agent 回复。发送失败时向客户端报告错误，不自动重发。弹窗关闭不触发 Host 的取消信号。

### 客户端共用会话弹窗

- [TabUploadMed.tsx](../src_client/views/upload-med/TabUploadMed.tsx) 的 `openSelf` 调用启动接口，通过 `loading="auto"` 在等待期间禁用重复点击，成功后用返回的 `sessionId` 和标题打开弹窗。
- 复用 [AiSessions.tsx](../src_client/views/upload-med/AiSessions.tsx) 已使用的 [openSessionPopup](../src_client/components/modal/SessionPopup.tsx)，由调用方传入会话 ID、标题和触发按钮。报告解析仍显示「医疗报告解析」，自述显示「自述 - 患者姓名」。保留返回按钮和关闭后焦点恢复行为。
- 弹窗正文沿用 [ParseConversation.tsx](../src_client/views/upload-med/ParseConversation.tsx) 的 `SessionBody`，按 `sessionId` 订阅并通过 `SessionProvider` 渲染嵌入式会话。组件挂载和重新订阅只负责显示会话，不触发创建或发送，也不改变 DSH 主窗口选中的会话。
- 「报告解析」卡片的统计和 `AiSessions` 最近三次批次列表仍只读取报告解析数据。自述会话不写入解析队列，不占用列表名额。

## 录入约定与实现范围

以下是期望的 Agent 行为，供验收时核对。沿用现有[自述技能](../src_host/templates/repo/.agents/skills/health-self-input/SKILL.md)和[追加脚本](../src_host/templates/repo/.agents/skills/health-self-input/scripts/update_self.ts)，本次不修改两者。

- 「我」指打开弹窗时选中的患者。明确指定其他患者时按姓名从 `user.json` 匹配，无法唯一确定时先追问。跨患者录入不改变 App 当前选中的患者。
- 信息足够时直接保存，成功后告知用户。病史和症状写入患者目录的 `self.json`，饮食写入 `diet.json`。时间推断和追问由技能处理。
- Agent 根据上下文区分新增与补充。明确纠正本次会话创建的记录时，期望更新原记录，避免重复新增。删除请求也交给 Agent 判断。现有脚本只支持追加，能否正确修改或删除需实测，App 不新增专用逻辑。
- 保留原表单和[自述接口](../src_host/routes/medical/self-report.ts)，详情页仍可编辑和删除历史自述。会话写入的文件沿用[仓库定时同步](../src_host/utils/repository-sync.ts)机制，每 60 秒触发一次同步检查。

## 验证情况

项目依赖基线为 DSH `0.3.0-rc.2`。[自动化测试](../tests/medical.test.mjs)使用模拟 DSH 验证患者校验、含空格的姓名、独立会话、模型设置、权限、首条指令、发送失败不重试和解析队列隔离。以下场景仍需在实际 DSH 环境验证。

- 首条消息只发送一次，技能能识别姓名和 key，并在 `workspace-write` 下执行脚本写入正确的患者目录。
- 分别验证默认患者、姓名含空格、指定其他患者和重名追问。
- 连续输入同一事件及其更正，检查实际文件中的记录数量和内容，确认 Agent 的回复与写入结果一致。
- 发送后立即关闭弹窗，检查任务能否完成、历史是否保留、文件能否同步。再次打开时应创建新会话。
- 在报告解析运行期间打开自述，确认两者的会话 ID、标题、权限和首条指令各自独立。自述不影响解析统计和最近三次批次列表，解析结束后仅归档对应的报告会话。
- 确认详情页编辑和删除、DSH 主窗口选中的会话及草稿不受影响。
