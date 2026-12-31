import assert from 'node:assert/strict'
import { test, vi } from 'vitest'
import { medReportSessionKit, SessionKit } from '../src_host/logic/dsh-session.ts'
import { mockMedicalDsh } from './helpers/dsh.mjs'

test('report sessions override creation and keep the shared session methods', () => {
  assert.notEqual(medReportSessionKit.create, SessionKit.create)
  for (const method of ['agent', 'archive', 'observe', 'prompt', 'whenIdle']) {
    assert.equal(medReportSessionKit[method], SessionKit[method])
  }
})

test('the initial report prompt uses the resolved session and current batch', async () => {
  const ctx = { sessionController: { prompt: async request => request } }
  const batch = {
    sessionId: 'resolved', requestId: 'request',
    files: ['report.pdf'], patient: { key: 'alice', name: 'Alice' },
  }
  const prompt = await medReportSessionKit.initPromit(ctx, batch, new AbortController().signal)
  assert.equal(prompt.sessionId, batch.sessionId)
  assert.equal(prompt.requestId, batch.requestId)
  assert.equal(prompt.content[0].text, '/health-parse-files {"files":["report.pdf"],"currPatientKey":"alice","currPatientName":"Alice"}')
})

test('whenIdle waits for maintenance even when the root reports idle, then rechecks child work', async () => {
  const dsh = mockMedicalDsh()
  const maintenance = Promise.withResolvers()
  dsh.session('root').idle = maintenance.promise
  dsh.waitForTreeWork = vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false)

  const idle = SessionKit.whenIdle(dsh.services, 'root')
  assert.equal(dsh.waitForTreeWork.mock.calls.length, 0)
  maintenance.resolve()
  await idle
  assert.equal(dsh.waitForTreeWork.mock.calls.length, 2)
})
