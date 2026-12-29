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

- 客户端将 [TabUploadMed.tsx](../src_client/views/upload-med/TabUploadMed.tsx) 的 `openSelf` 改为打开会话弹窗。复用 [ParseConversation.tsx](../src_client/views/upload-med/ParseConversation.tsx) 的会话订阅、`SessionProvider` 和嵌入式视图，不改变 DSH 主窗口选中的会话。
- Host 通过 `getBinding()` 获取当前健康仓库，以 `localProjectPath` 为 `cwd`。参考 [dsh-session.ts](../src_host/logic/dsh-session.ts) 的创建和发送流程，使用 `sessionController.create` 创建会话，通过 `sessionController.prompt` 发送首条消息。自述不加入报告解析队列。
- 会话标题使用「自述 - 患者姓名」。权限设为 `workspace-write`，允许写入健康仓库。仅对本次会话的 DeepSeek 模型将 `reasoningEffort` 设为 `low`，其他模型沿用默认配置。

## 录入约定与实现范围

以下是期望的 Agent 行为，供验收时核对。沿用现有[自述技能](../src_host/templates/repo/.agents/skills/health-self-input/SKILL.md)和[追加脚本](../src_host/templates/repo/.agents/skills/health-self-input/scripts/update_self.ts)，本次不修改两者。

- 「我」指打开弹窗时选中的患者。明确指定其他患者时按姓名从 `user.json` 匹配，无法唯一确定时先追问。跨患者录入不改变 App 当前选中的患者。
- 信息足够时直接保存，成功后告知用户。病史和症状写入患者目录的 `self.json`，饮食写入 `diet.json`。时间推断和追问由技能处理。
- Agent 根据上下文区分新增与补充。明确纠正本次会话创建的记录时，期望更新原记录，避免重复新增。删除请求也交给 Agent 判断。现有脚本只支持追加，能否正确修改或删除需实测，App 不新增专用逻辑。
- 保留原表单和[自述接口](../src_host/routes/medical/self-report.ts)，详情页仍可编辑和删除历史自述。会话写入的文件沿用[仓库定时同步](../src_host/utils/repository-sync.ts)机制，每 60 秒触发一次同步检查。

## 待验证

方案基于本机 DSH `0.3.0-rc.5` 源码，项目依赖基线为 `0.3.0-rc.2`，尚未运行验证。

- 首条消息只发送一次，技能能识别姓名和 key，并在 `workspace-write` 下执行脚本写入正确的患者目录。
- 分别验证默认患者、姓名含空格、指定其他患者和重名追问。
- 连续输入同一事件及其更正，检查实际文件中的记录数量和内容，确认 Agent 的回复与写入结果一致。
- 发送后立即关闭弹窗，检查任务能否完成、历史是否保留、文件能否同步。再次打开时应创建新会话。
- 确认详情页编辑和删除、报告解析会话及 DSH 主窗口草稿不受影响。
