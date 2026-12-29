# 自述录入方案（DSH 原生会话）

点击「自述」打开独立的 DSH 会话弹窗，沿用原生消息列表、输入框和发送流程。新会话首次打开时，在草稿中预填 `/health-self-input `，用户直接在后面输入自述。

**首次预填只能显式触发一次技能。** 后续消息沿用同一会话的上下文。若要再次显式调用，用户可以手动输入 `/health-self-input`。当前方案无法保证每条消息都重新加载技能。

## 用户操作

1. 点击「自述」，打开一个新会话。弹窗标题下方显示示例提示「我今天肚子不舒服/XX今天吃了.../我有XX病史」。预填草稿后，原生输入框已有内容，空白时的 placeholder 不会显示。
2. 输入框中已有可编辑的技能指令和一个尾随空格。用户补充内容后点击发送，例如 `/health-self-input 我今天肚子不舒服`。打开窗口时不自动发送消息。
3. 用户接着输入「昨天晚上也有点疼」，Agent 根据上文理解这条补充。用户也可以在同一窗口回答 Agent 的追问。
4. 关闭弹窗时释放会话订阅，保留会话历史。建议下次点击「自述」新建会话，避免沿用上次的患者信息。

## 接入方式

- 在 [TabUploadMed.tsx 的 openSelf](../src_client/views/upload-med/TabUploadMed.tsx#L153) 中将表单入口切换为会话弹窗。
- Host 通过 `getBinding()` 获取当前健康仓库，以 `localProjectPath` 为 `cwd` 创建会话。可参考 [createMedicalSession](../src_host/logic/dsh-session.ts#L54) 的会话创建流程。自述无需加入报告解析队列。
- 客户端复用 [ParseConversation.tsx](../src_client/views/upload-med/ParseConversation.tsx) 中的会话订阅、`SessionProvider` 和嵌入式视图。只在新建自述会话时初始化草稿，避免影响查看报告解析会话或普通聊天。
- 在 [客户端类型](../src_client/types.ts) 中补充会话引用的 `ready` 及相关类型。当前项目只声明了 `release()`。

取得 `ctx.sessions.retain()` 返回的 `reference` 后，可按以下方式初始化原生草稿。

```ts
const binding = await reference.ready
const conversation = binding.ctx.get('conversation')
const result = conversation?.input.requestDraftInitialization(binding, {
  prompt: '/health-self-input ',
  whenDraftExists: 'keep',
})
```

返回 `applied` 表示已预填，`preserved` 表示保留已有草稿，`blocked` 表示当前无法初始化。若会话服务不可用，示例中的 `result` 为 `undefined`。只有实际发送的消息保留了完整指令，且技能可用，DSH 才会通过该指令加载技能。指令会出现在草稿中，用户可以修改或删除。

## 技能接入前提

调研时，[自述技能模板](../src_host/templates/repo/.agents/skills/health-self-input/SKILL.md) 的名称仍为 `health-parse-files`，正文也是报告解析流程。接入前需将名称改为 `health-self-input`，编写自述处理规则，并通过[现有安装机制](../src_host/templates/install-skills.ts)同步到绑定仓库。

建议在技能中约定「我」对应当前选中的患者，明确提到姓名时按姓名匹配，无法确定时先追问。实现时需明确技能如何取得当前患者信息，并区分对上一条记录的补充和新自述。写入规则可参考[现有自述接口](../src_host/routes/medical/self-report.ts)。

## 验证范围

以上结论来自本机 DSH `0.3.0-rc.5` 源码，项目依赖基线为 `0.3.0-rc.2`。草稿接口见 `dsh-client-ui-conversation/src/client/contract/input.ts`，技能指令识别见 `dsh-tool-skill/src/index.ts`。尚未运行验证。

接入后重点检查以下行为。

- 首次打开时指令只出现一次，尾随空格保留，输入中文后能正确识别技能。
- 发送后能看到技能加载记录。第二条普通消息能结合上文补充记录，且不会重复新增。
- 指定其他患者或姓名有歧义时，记录归属正确或先发起追问。
- 关闭再打开时新建会话，原有报告解析会话和 DSH 主窗口的草稿不受影响。
