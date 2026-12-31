import { randomUUID } from 'node:crypto'
import type { Patient } from '@host/types'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import type {} from '@deepseek-ai/dsh-session-query'
import type {} from '@deepseek-ai/dsh-permission-presets'
import type {} from '@deepseek-ai/dsh-subagent'
import type { MedicalBatch } from '@host/medical/queue'

type SessionId = Parameters<Context['agents']['get']>[0]
type PromptRequest = Parameters<Context['sessionController']['prompt']>[0]

type SessionRequest = { sessionId: string, requestId: string }

interface CreateOptions {
  cwd: string
  sessionId: string
  title?: string
  configure?: (agent: NonNullable<ReturnType<Context['agents']['get']>>) => void
}

async function create(ctx: Context, { cwd, sessionId, title, configure }: CreateOptions) {
  const session = await ctx.sessionController.create({ cwd, sessionId: sessionId as SessionId })
  if (configure) {
    const agent = SessionKit.agent(ctx, session.sessionId)
    if (!agent) throw new Error('未找到会话代理')
    configure(agent)
  }
  if (title) {
    await ctx.sessionController.rename({ sessionId: session.sessionId, title }).catch(() => {}) // 标题设置失败不影响会话
  }
  return session
}

/** 从指定请求开始，按主会话最后一轮的结束原因判断结果。 */
async function observe(ctx: Context, { sessionId, requestId }: SessionRequest, signal: AbortSignal) {
  try {
    using observation = await ctx.sessionQuery.observeSession(sessionId as SessionId, {
      signal, projectionMode: 'none',
    })
    let accepted = false
    let turn: number | undefined
    let started = false
    let outcome: 'completed' | 'interrupted' | undefined
    for (const event of observation.events) {
      switch (event.type) {
        case 'agent/inbox/spliced':
          if (event.data.inserted.some(message => matchesRequest(message.source, requestId))) accepted = true
          break
        case 'user/message':
          if (matchesRequest(event.data.source, requestId)) {
            accepted = true
            started = true
          }
          break
        case 'turn/start':
          outcome = undefined
          turn = event.data.turn
          break
        case 'turn/end':
          if (started && turn === event.data.turn) {
            outcome = event.data.reason.kind === 'completed' ? 'completed' : 'interrupted'
          }
          turn = undefined
          break
      }
    }
    return { accepted, outcome }
  } catch (error) {
    if ((error as { code?: string })?.code === 'SESSION_QUERY_SESSION_NOT_FOUND') return { accepted: false }
    throw error
  }
}

function matchesRequest(source: { kind: string }, requestId: string) {
  return source.kind === 'user' && 'rpcId' in source && source.rpcId === requestId
}

function prompt(ctx: Context, { sessionId, requestId }: SessionRequest, text: string, signal: AbortSignal) {
  return ctx.sessionController.prompt({
    sessionId: sessionId as SessionId,
    requestId: requestId as PromptRequest['requestId'],
    mode: 'queue',
    content: [{ type: 'text', text }],
  }, signal)
}

function agent(ctx: Context, sessionId: string) {
  return ctx.agents.get(sessionId as SessionId)
}

/** 等待主会话和子任务全部空闲。 */
async function whenIdle(ctx: Context, sessionId: string) {
  while (true) {
    const current = agent(ctx, sessionId)
    if (!current) return
    // 维护任务期间状态仍是 idle，需等待原生 whenIdle。
    await current.whenIdle()
    if (agent(ctx, sessionId) !== current) continue
    // 子任务回传结果可能唤醒主会话，也可能触发下一批子任务。
    const joined = await ctx.subagents.waitForTreeWork(current)
    if (!joined && agent(ctx, sessionId) === current && current.status === 'idle') return
  }
}

function archive(ctx: Context, sessionId: string) {
  return ctx.workspaceRegistry.archiveSession(sessionId as SessionId)
    .catch(error => console.warn('[dsh-health] Failed to archive session', error))
}

export const SessionKit = { create, observe, prompt, whenIdle, archive, agent }

function setLowReasoning(agent: NonNullable<ReturnType<typeof SessionKit.agent>>) {
  const selection = agent.model.current()
  if (selection && /(^|\/)deepseek(?:[-/]|$)/i.test(selection.model)) {
    agent.model.select({ ...selection, reasoningEffort: 'low' as typeof selection.reasoningEffort })
  }
}

export const selfSessionKit = {
  // 每次打开只提交一次首条指令，后续对话由 DSH 接管。
  async start(ctx: Context, cwd: string, patient: Patient, signal: AbortSignal) {
    const title = `自述 - ${patient.name}`
    const { sessionId } = await SessionKit.create(ctx, {
      cwd, sessionId: randomUUID(), title,
      configure: agent => {
        setLowReasoning(agent)
        ctx.permissionPresets.set(agent.session, 'workspace-write')
      },
    })
    await SessionKit.prompt(ctx, { sessionId, requestId: randomUUID() },
      `/health-self-input ${patient.name} ${patient.key}`, signal)
    return { sessionId, title }
  },
}

export const medReportSessionKit = {
  ...SessionKit,

  /** 创建解析会话，只调整本次会话的模型和权限。 */
  create(ctx: Context, cwd: string, { sessionId, patient, files }: MedicalBatch) {
    return SessionKit.create(ctx, {
      cwd,
      sessionId,
      title: `资料解析json - ${patient.name}（${files.length}份）`,
      configure: agent => {
        setLowReasoning(agent)
        ctx.permissionPresets.set(agent.session, 'danger-full-access')
      },
    })
  },

  initPromit(ctx: Context, batch: MedicalBatch, signal: AbortSignal) {
    const { patient, files } = batch
    const data = {
      files,
      currPatientKey: patient.key,
      currPatientName: patient.name,
    }

    return SessionKit.prompt(ctx, batch, `/health-parse-files ${JSON.stringify(data)}`, signal)
  },
}
