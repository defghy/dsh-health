import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller'
import type {} from '@deepseek-ai/dsh-permission-presets'
import type {} from '@deepseek-ai/dsh-session-query'
import type { MedicalBatch } from '@host/medical/queue'

type SessionId = Parameters<Context['agents']['get']>[0]
type PromptRequest = Parameters<Context['sessionController']['prompt']>[0]

/** 从解析请求开始，按主会话最后一轮的结束原因判断结果。 */
export async function observeMedicalSession(ctx: Context, batch: MedicalBatch, signal: AbortSignal) {
  try {
    using observation = await ctx.sessionQuery.observeSession(batch.sessionId as SessionId, {
      signal, projectionMode: 'none',
    })
    let accepted = false
    let turn: number | undefined
    let started = false
    let outcome: MedicalBatch['terminal']
    for (const event of observation.events) {
      switch (event.type) {
        case 'agent/inbox/spliced':
          if (event.data.inserted.some(message => matchesRequest(message.source, batch.requestId))) accepted = true
          break
        case 'user/message':
          if (matchesRequest(event.data.source, batch.requestId)) {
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

export async function createMedicalSession(ctx: Context, cwd: string, batch: MedicalBatch) {
  const session = await ctx.sessionController.create({ cwd, sessionId: batch.sessionId as SessionId })
  const agent = ctx.agents.get(session.sessionId)
  if (!agent) throw new Error('未找到资料解析会话')
  // 只调整本次解析会话，避免覆盖 DSH 的默认模型配置。
  const selection = agent.model.current()
  if (selection && /(^|\/)deepseek(?:[-/]|$)/i.test(selection.model)) {
    agent.model.select({ ...selection, reasoningEffort: 'low' as typeof selection.reasoningEffort })
  }
  ctx.permissionPresets.set(agent.session, 'danger-full-access')
  await ctx.sessionController.rename({
    sessionId: session.sessionId,
    title: `资料解析json - ${batch.patient.name}（${batch.files.length}份）`,
  }).catch(() => {}) // 设置标题失败时仍继续解析文件
  return session
}

export function submitMedicalPrompt(ctx: Context, batch: MedicalBatch, signal: AbortSignal) {
  const data = {
    files: batch.files,
    currPatientKey: batch.patient.key,
    currPatientName: batch.patient.name,
  }
  return ctx.sessionController.prompt({
    sessionId: batch.sessionId as SessionId,
    requestId: batch.requestId as PromptRequest['requestId'],
    mode: 'queue',
    content: [{ type: 'text', text: `/health-parse-files ${JSON.stringify(data)}` }],
  }, signal)
}

export function archiveMedicalSession(ctx: Context, batch: MedicalBatch) {
  return ctx.workspaceRegistry.archiveSession(batch.sessionId as SessionId)
    .catch(error => console.warn('[dsh-health] Failed to archive parse session', error))
}

export function medicalAgent(ctx: Context, batch: MedicalBatch) {
  return ctx.agents.get(batch.sessionId as SessionId)
}
