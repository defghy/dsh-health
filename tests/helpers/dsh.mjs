import assert from 'node:assert/strict'

export function mockMedicalDsh() {
  const dsh = { prompts: [], archived: [], creates: [], cancellations: [], observeErrors: 0, sessions: new Map() }
  dsh.session = id => {
    if (!dsh.sessions.has(id)) {
      const record = { events: [] }
      record.agent = {
        status: 'idle',
        session: { id },
        model: {
          current: () => record.selection ?? dsh.defaultModel,
          select: selection => { record.selection = selection },
        },
        whenIdle: () => record.idle ?? Promise.resolve(),
        cancel(cause) {
          dsh.cancellations.push({ id, cause })
          if (!dsh.holdCancel) dsh.end(id, 'aborted')
        },
      }
      dsh.sessions.set(id, record)
    }
    return dsh.sessions.get(id)
  }
  dsh.accept = (id, requestId, start = true) => {
    const record = dsh.session(id)
    const message = { id: requestId, source: { kind: 'user', rpcId: requestId } }
    record.events.push({ type: 'agent/inbox/spliced', data: { inserted: [message] } })
    if (start) {
      record.events.push({ type: 'turn/start', data: { turn: 1 } }, { type: 'user/message', data: message })
      record.agent.status = 'running'
      const idle = Promise.withResolvers()
      record.idle = idle.promise
      record.resolveIdle = idle.resolve
    }
  }
  dsh.end = (id, kind, turn = 1) => {
    const record = dsh.session(id)
    record.events.push({ type: 'turn/end', data: { turn, reason: { kind } } })
    record.agent.status = 'idle'
    record.resolveIdle?.()
  }
  dsh.services = {
    sessionController: {
      async create(request) {
        dsh.creates.push(request)
        const sessionId = await dsh.beforeCreate?.(request) ?? request.sessionId
        dsh.session(sessionId)
        return { sessionId }
      },
      async rename({ sessionId, title }) {
        dsh.session(sessionId).title = title
      },
      async prompt(prompt) {
        const self = prompt.content[0].text.startsWith('/health-self-input ')
        assert.equal(dsh.session(prompt.sessionId).preset, self ? 'workspace-write' : 'danger-full-access')
        dsh.prompts.push(prompt)
        dsh.accept(prompt.sessionId, prompt.requestId)
        await dsh.afterAcceptance?.(prompt)
        return { accepted: true }
      },
    },
    sessionQuery: {
      async observeSession(id) {
        if (dsh.observeErrors > 0) {
          dsh.observeErrors--
          throw new Error('Temporary DSH query failure')
        }
        const record = dsh.sessions.get(id)
        if (!record) throw Object.assign(new Error('missing'), { code: 'SESSION_QUERY_SESSION_NOT_FOUND' })
        return { events: [...record.events], [Symbol.dispose]() {} }
      },
    },
    permissionPresets: {
      set(session, preset) { dsh.session(session.id).preset = preset },
    },
    subagents: { async waitForTreeWork(agent) { return dsh.waitForTreeWork?.(agent) ?? false } },
    agents: { get: id => dsh.sessions.get(id)?.agent },
    sessions: { async flush() { return true } },
  }
  return dsh
}
