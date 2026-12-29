import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { reqPreviewMedicalFiles, reqStartSelfSession, reqUploadMedicalFiles } from '../src_client/api.ts'
import { vi } from 'vitest'
import { auth, repo, uploadReport } from './helpers/host.mjs'
import { git } from './helpers/git.mjs'
import { test, testParsing, eventually, syncState, initialTime } from './fixtures.mjs'

const medical = 'medical'

const queuePath = (host, id) => join(dirname(host.local), '.state', id, 'parse.json')
const readQueue = (host, id) => readFile(queuePath(host, id), 'utf8').then(JSON.parse)
const readRawFiles = host => readFile(join(host.local, 'rawfiles.json'), 'utf8').then(JSON.parse)

function runMedicalScript(root, raw, reports, reason, crop) {
  const script = join(root, '.agents', 'skills', 'health-parse-files', 'scripts', 'update_health.mts')
  const args = [script, '--raw', raw, '--reports', JSON.stringify(reports),
    '--curr-patient-key', 'alice', '--curr-patient-name', 'Alice']
  if (crop !== undefined) args.push('--crop', JSON.stringify(crop))
  if (reason !== undefined) args.push('--reason', reason)
  execFileSync(process.execPath, args, { cwd: root, stdio: 'pipe' })
}
const medicalStatus = host => host.post(medical, { action: 'status' })

test('medical upload validates the binding, patient and single-file request before writing', async ({ host }) => {
  assert.equal((await medicalStatus(host)).error, 'bindingChanged')
  assert.equal((await uploadReport(host, 'report.pdf', 'report')).error, 'bindingChanged')
  await host.start()
  assert.equal((await uploadReport(host, 'report.pdf', 'report')).error, 'medicalPatientRequired')
  await host.post('patients', { action: 'select', key: 'alice' })
  assert.equal((await uploadReport(host, 'report.pdf', 'report', 'application/pdf', true)).error, 'medicalFileInvalid')
  assert.equal((await uploadReport(host, 'report.bin', 'report', 'text/plain')).error, 'medicalFileInvalid')
  await assert.rejects(access(join(host.local, 'raw')), { code: 'ENOENT' })
  await assert.rejects(access(join(host.local, 'parse.json')), { code: 'ENOENT' })
})

test('medical upload atomically registers unique names and recovers an orphaned original', async ({ host, patient }) => {
  const { id } = patient.repository
  const savedName = `报告_${createHash('md5').update('report').digest('hex')}.PDF`
  await mkdir(join(host.local, 'raw'))
  await writeFile(join(host.local, 'raw', savedName), 'different content')
  assert.equal((await patient.upload('报告.PDF', 'report')).error, 'medicalFileConflict')
  assert.equal(await readFile(join(host.local, 'raw', savedName), 'utf8'), 'different content')
  await writeFile(join(host.local, 'raw', savedName), 'report')
  const results = await Promise.all(Array.from({ length: 3 }, () => patient.upload('报告.PDF', 'report')))
  assert.equal(results.filter(result => result.ok && !result.duplicate).length, 1)
  assert.equal(results.filter(result => result.ok && result.duplicate).length, 2)
  const queue = await readQueue(host, id)
  assert.equal(queue.files.length, 1)
  assert.equal(queue.files[0].savedName, savedName)
  for (const state of ['queued', 'parsing', 'succeeded', 'failed']) {
    await writeFile(join(host.local, 'rawfiles.json'), JSON.stringify({ [savedName]: { state } }))
    const duplicate = state === 'succeeded' || state === 'queued'
    assert.deepEqual(await patient.upload('报告.PDF', 'report'), {
      ok: true, duplicate, state: duplicate ? state : 'queued',
    })
  }
  assert.equal((await patient.upload('报告.PDF', 'other')).duplicate, false)
  assert.equal((await patient.upload('other.PDF', 'report')).duplicate, false)
  assert.deepEqual((await medicalStatus(host)).counts, { queued: 3, parsing: 0, succeeded: 0, failed: 0 })
  assert.equal(git(host.local, 'ls-files', 'raw', 'parse.json'), '')
})

test('medical status fills gaps in memory and upload persists missing index entries', async ({ host, github }) => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: initialTime })
  const { id } = await host.start()
  const reportName = name => `${name}_${createHash('md5').update(name).digest('hex')}.pdf`
  const queue = { version: 1, files: [
    { originalName: 'old.tif', savedName: 'old.tif', sequence: 1, state: 'failed', exifCreateDate: '2026-01-02 03:04:05' },
    { originalName: 'overlap.pdf', savedName: reportName('overlap'), sequence: 2, state: 'queued' },
  ], batches: [] }
  await mkdir(dirname(queuePath(host, id)), { recursive: true })
  await writeFile(queuePath(host, id), JSON.stringify(queue))
  await writeFile(join(host.local, 'rawfiles.json'), JSON.stringify({
    [reportName('overlap')]: { state: 'succeeded' }, [reportName('remote')]: { state: 'parsing' },
  }))

  assert.deepEqual((await medicalStatus(host)).counts, { queued: 0, parsing: 1, succeeded: 1, failed: 1 })
  assert.deepEqual(await readQueue(host, id), queue)
  assert.deepEqual(await readRawFiles(host), {
    [reportName('overlap')]: { state: 'succeeded' },
    [reportName('remote')]: { state: 'parsing' },
  })
  await host.post('patients', { action: 'select', key: 'alice' })
  assert.deepEqual(await uploadReport(host, 'remote.pdf', 'remote'), { ok: true, duplicate: false, state: 'queued' })
  assert.equal(await readFile(join(host.local, 'raw', reportName('remote')), 'utf8'), 'remote')
  assert.deepEqual((await readRawFiles(host))['old.tif'], { state: 'failed', exifCreateDate: '2026-01-02 03:04:05' })
  await host.post(repo, { action: 'status' })
  vi.advanceTimersByTime(0)
  await syncState(host, 'idle')
  assert.deepEqual(JSON.parse(git(github.remotePath, 'show', 'main:rawfiles.json')), await readRawFiles(host))
})


const getArguments = prompt => JSON.parse(prompt.content[0].text.substring('/health-parse-files '.length))
const batches = (host, count) => eventually(() => medicalStatus(host), value => value.batches?.length === count, 'batches')
const promptCount = (dsh, count) => eventually(() => dsh.prompts.length, value => value === count, 'prompts')
const batchState = (host, index, state) => eventually(() => medicalStatus(host),
  value => value.batches?.[index]?.state === state, state)

testParsing('photo date survives retries and fills only missing report dates before deduplication', async ({ dsh, host, patient }) => {
  // 最小 TIFF 目录，唯一的 ASCII 标签为 DateTimeOriginal (0x9003)。
  const photo = Buffer.concat([
    Buffer.from('49492a0008000000010003900200140000001a00000000000000', 'hex'),
    Buffer.from('2026:12:16 14:30:25\0'),
  ])
  const upload = () => uploadReport(host, 'photo.tif', photo, 'image/tiff')
  const exifCreateDate = '2026-12-16 14:30:25'
  assert.equal((await upload()).ok, true)
  await promptCount(dsh, 1)
  const [name] = getArguments(dsh.prompts[0]).files
  assert.deepEqual((await readRawFiles(host))[name], { state: 'parsing', exifCreateDate })
  runMedicalScript(host.local, name, [], '无文字')
  assert.deepEqual((await readRawFiles(host))[name], { state: 'failed', reason: '无文字', exifCreateDate })
  dsh.end(dsh.prompts[0].sessionId, 'completed')
  await batchState(host, 0, 'completed')
  assert.equal((await upload()).state, 'queued')
  await promptCount(dsh, 2)
  assert.deepEqual((await readRawFiles(host))[name], { state: 'parsing', exifCreateDate })

  const reports = [{ type: 'lab' }, { type: 'lab', date: '2025-01-01' }, { type: 'lab', date: null }, { type: 'lab', date: '' }]
  runMedicalScript(host.local, name, reports)
  runMedicalScript(host.local, name, reports)
  const labs = JSON.parse(await readFile(join(host.local, 'users', 'alice', 'lab.json'), 'utf8'))
  assert.deepEqual(labs.map(report => report.date), ['2026-12-16', '2025-01-01', '2026-12-16', '2026-12-16'])
  assert.deepEqual((await readRawFiles(host))[name], { state: 'succeeded', exifCreateDate })
})

test('unreadable images upload without a date', async ({ host, patient }) => {
  assert.equal((await uploadReport(host, 'photo.jpg', 'invalid', 'image/jpeg')).ok, true)
  assert.deepEqual(Object.values(await readRawFiles(host)), [{ state: 'queued' }])
})

test('text documents support folder preview and upload without a specific MIME type', async ({ host, patient }) => {
  const files = ['记录.MD', '病史.markdown', '报告.json', '说明.txt', '结果.xml', '指标.yaml', '数据.yml'].map(name =>
    new File(['data'], name, { type: 'application/octet-stream' }))
  const preview = await reqPreviewMedicalFiles(files)
  assert.deepEqual(preview.files, files.map(({ name }, index) => ({ name, index })))
  assert.equal((await uploadReport(host, '报告.json', '{}', 'application/json')).ok, true)
})

testParsing('spreadsheets support folder preview, upload and original-file archiving', async ({ dsh, host, patient }) => {
  const files = ['报告.XLSX', '历史.xls', '指标.ods', '记录.csv', '结果.tsv'].map(name =>
    new File(['data'], name, { type: 'application/octet-stream' }))
  const preview = await reqPreviewMedicalFiles([...files, new File(['lock'], '~$报告.xlsx')])
  assert.deepEqual(preview.files, files.map(({ name }, index) => ({ name, index })))
  assert.equal(preview.failed, 1)
  assert.equal((await uploadReport(host, files[0].name, 'data', '')).ok, true)
  await promptCount(dsh, 1)
  const [name] = getArguments(dsh.prompts[0]).files
  const cache = join(host.local, '.cache', 'xlsx', name + '.json')
  await mkdir(dirname(cache), { recursive: true })
  await writeFile(cache, '{}')
  runMedicalScript(host.local, name, [{ type: 'lab', name: 'Lab', items: [] }])
  assert.equal(await readFile(join(host.local, 'users', 'alice', 'raw', name), 'utf8'), 'data')
  await assert.rejects(access(cache), { code: 'ENOENT' })
})

testParsing('folder preview filters duplicates without starting parsing or saving originals', async ({ dsh, host, patient }) => {
  const pdf = content => new File([content], '报告.pdf', { type: 'application/pdf' })
  const files = [pdf('one'), pdf('one'), pdf('two'), pdf('')]
  const preview = await reqPreviewMedicalFiles(files)
  assert.deepEqual(preview, {
    ok: true, duplicates: 1, failed: 1,
    files: [{ name: '报告.pdf', index: 0 }, { name: '报告.pdf', index: 2 }],
  })
  assert.deepEqual((await medicalStatus(host)).counts, { queued: 0, parsing: 0, succeeded: 0, failed: 0 })
  await assert.rejects(access(join(host.local, 'raw')), { code: 'ENOENT' })
  assert.equal(dsh.prompts.length, 0)

  const selected = preview.files.map(({ index }) => files[index])
  assert.deepEqual(await reqUploadMedicalFiles(selected), { ok: true, uploaded: 2, duplicates: 0, failed: 0 })
  await promptCount(dsh, 1)
  assert.deepEqual(await reqPreviewMedicalFiles(files), { ok: true, files: [], duplicates: 3, failed: 1 })
})

testParsing('multiple selected documents enter the queue before parsing and report partial failures', async ({ dsh, host, patient }) => {
  const { id } = patient.repository
  assert.deepEqual((await medicalStatus(host)).counts, { queued: 0, parsing: 0, succeeded: 0, failed: 0 })
  const other = dsh.session('other')
  other.preset = 'workspace-write'
  const form = new FormData()
  form.append('file', new Blob(['first'], { type: 'application/pdf' }), 'first.pdf')
  form.append('file', new Blob(['first'], { type: 'application/pdf' }), 'first.pdf')
  form.append('file', new Blob(['invalid'], { type: 'text/plain' }), 'invalid.bin')
  form.append('file', new Blob(['second'], { type: 'image/png' }), 'second.png')
  assert.deepEqual(await host.post(medical, { action: 'upload-batch' }, form), { ok: true, uploaded: 2, duplicates: 1, failed: 1 })

  await promptCount(dsh, 1)
  assert.equal(other.preset, 'workspace-write')
  const { files } = await readQueue(host, id)
  assert.deepEqual(files.map(file => file.originalName), ['first.pdf', 'second.png'])
  assert.deepEqual(getArguments(dsh.prompts[0]).files, files.map(file => file.savedName))
  assert.deepEqual((await medicalStatus(host)).counts, { queued: 0, parsing: 2, succeeded: 0, failed: 0 })
})

testParsing('self sessions use the selected patient and stay independent of report parsing', async ({ dsh, host, patient }) => {
  await host.post('patients', { action: 'rename', key: 'alice', name: 'Alice Chen', operationId: 'rename' })
  await patient.upload('first.pdf', 'one')
  await promptCount(dsh, 1)
  const report = dsh.prompts[0]
  const before = await medicalStatus(host)
  dsh.defaultModel = { model: 'deepseek-v4.1-flash', reasoningEffort: 'high' }
  dsh.beforeCreate = () => 'resolved-self'
  const first = await reqStartSelfSession('alice')
  assert.deepEqual(first, { ok: true, sessionId: 'resolved-self', title: '自述 - Alice Chen' })
  assert.equal(dsh.creates[1].cwd, host.local)
  const session = dsh.session(first.sessionId)
  assert.equal(session.title, first.title)
  assert.equal(session.preset, 'workspace-write')
  assert.equal(session.selection.reasoningEffort, 'low')
  assert.equal(dsh.defaultModel.reasoningEffort, 'high')
  const prompt = dsh.prompts[1]
  assert.equal(prompt.sessionId, first.sessionId)
  assert.equal(prompt.mode, 'queue')
  assert.deepEqual(prompt.content, [{ type: 'text', text: '/health-self-input Alice Chen alice' }])
  assert.notEqual(prompt.requestId, dsh.creates[1].sessionId)

  dsh.beforeCreate = undefined
  dsh.defaultModel = { model: 'other-model', reasoningEffort: 'high' }
  const next = await reqStartSelfSession('alice')
  assert.equal(next.ok, true)
  assert.notEqual(next.sessionId, first.sessionId)
  assert.equal(dsh.session(next.sessionId).selection, undefined)
  assert.equal(dsh.prompts.length, 3)
  assert.notEqual(dsh.prompts[2].requestId, prompt.requestId)
  assert.deepEqual(await medicalStatus(host), before)
  for (const id of [first.sessionId, next.sessionId, report.sessionId]) dsh.end(id, 'completed')
  await eventually(() => dsh.archived.length, count => count === 1, 'report archived')
  assert.deepEqual(dsh.archived, [report.sessionId])
})

testParsing('self sessions reject stale patients and never resend on prompt failure', async ({ dsh, host, patient }) => {
  assert.equal((await reqStartSelfSession('bob')).error, 'patientChanged')
  assert.equal(dsh.creates.length, 0)
  dsh.afterAcceptance = () => { throw new Error('Lost receipt') }
  const result = await host.post(medical, { action: 'start-self', patientKey: 'alice' })
  assert.equal(result.error, 'selfSessionFailed')
  assert.equal(dsh.prompts.length, 1)
  assert.equal(dsh.creates.length, 1)
})

testParsing('only DeepSeek parsing sessions use low reasoning effort', async ({ dsh, patient }) => {
  dsh.defaultModel = { provider: 'opencode-go', model: 'deepseek-v4.1-flash', reasoningEffort: 'high' }
  await patient.upload('first.pdf', 'one')
  await promptCount(dsh, 1)
  const { sessionId } = dsh.prompts[0]
  assert.deepEqual(dsh.session(sessionId).selection, { ...dsh.defaultModel, reasoningEffort: 'low' })
  assert.equal(dsh.defaultModel.reasoningEffort, 'high')

  dsh.defaultModel = { provider: 'opencode-go', model: 'other-model', reasoningEffort: 'high' }
  await patient.upload('second.pdf', 'two')
  dsh.end(sessionId, 'completed')
  await promptCount(dsh, 2)
  assert.equal(dsh.session(dsh.prompts[1].sessionId).selection, undefined)
})

testParsing('completed sessions are archived once and stay in recent batches across restart', async ({ dsh, host, patient }) => {
  await patient.upload('first.pdf', 'one')
  await promptCount(dsh, 1)
  const { sessionId } = dsh.prompts[0]
  dsh.end(sessionId, 'completed')
  await eventually(() => dsh.archived.length, count => count === 1, 'session archived')
  host.restart()
  await patient.upload('second.pdf', 'two')
  await promptCount(dsh, 2)
  assert.deepEqual(dsh.archived, [sessionId])
  assert.equal((await medicalStatus(host)).batches[0].sessionId, sessionId)
})

testParsing('an archive failure does not block the next batch', async ({ dsh, host, patient }) => {
  const error = new Error('Session still active')
  vi.spyOn(host.registry, 'archiveSession').mockRejectedValueOnce(error)
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
  await patient.upload('first.pdf', 'one')
  await promptCount(dsh, 1)
  await patient.upload('second.pdf', 'two')
  dsh.end(dsh.prompts[0].sessionId, 'completed')
  await promptCount(dsh, 2)
  assert.equal((await medicalStatus(host)).batches[0].state, 'completed')
  assert.ok(warning.mock.calls.some(args => args.includes(error)))
})

testParsing('medical queue uses FIFO batches of 50 and the patient selected at each start', async ({ dsh, host, repository }) => {
  await host.post('patients', { action: 'add', key: 'bob', name: 'Bob', operationId: 'add-bob' })
  await host.post('patients', { action: 'select', key: 'alice' })
  await uploadReport(host, 'first.png', 'image', 'image/png')
  await promptCount(dsh, 1)
  assert.equal(dsh.creates[0].cwd, host.local)
  assert.match(dsh.prompts[0].content[0].text, /^\/health-parse-files /)
  assert.equal(dsh.prompts[0].mode, 'queue')
  assert.equal(getArguments(dsh.prompts[0]).currPatientName, 'Alice')

  for (let index = 0; index < 51; index++) {
    assert.equal((await uploadReport(host, `file-${index}.pdf`, 'report')).ok, true)
  }
  await host.post('patients', { action: 'select', key: 'bob' })
  assert.equal(dsh.prompts.length, 1)
  dsh.end(dsh.prompts[0].sessionId, 'completed')
  await promptCount(dsh, 2)
  const payload = getArguments(dsh.prompts[1])
  assert.equal(payload.currPatientKey, 'bob')
  assert.equal(payload.currPatientName, 'Bob')
  assert.deepEqual(payload.files.map(name => Number(name.match(/^file-(\d+)_/)[1])), Array.from({ length: 50 }, (_, index) => index))

  // Simulate the current selection becoming invalid between batches.
  const users = join(host.local, 'user.json')
  await writeFile(users, JSON.stringify([{ key: 'alice', name: 'Alice' }]))
  dsh.end(dsh.prompts[1].sessionId, 'completed')
  const state = await batchState(host, 1, 'completed')
  assert.deepEqual(state.batches.map(batch => batch.sessionId), dsh.prompts.map(prompt => prompt.sessionId))
  assert.equal(state.counts.queued, 1)
  assert.equal(state.current, null)
  await host.post('patients', { action: 'select', key: 'alice' })
  await promptCount(dsh, 3)
  assert.match(getArguments(dsh.prompts[2]).files[0], /^file-50_/)
  assert.equal(getArguments(dsh.prompts[2]).currPatientKey, 'alice')
  assert.equal((await readRawFiles(host))[payload.files[0]].state, 'parsing')
})

testParsing('medical queue waits for child work and the parent follow-up turn', async ({ dsh, host, patient }) => {
  await patient.upload('first.pdf', 'one')
  await promptCount(dsh, 1)
  await patient.upload('second.pdf', 'two')
  const { sessionId } = dsh.prompts[0]
  const record = dsh.session(sessionId)
  const children = Promise.withResolvers()
  const waiting = Promise.withResolvers()
  dsh.waitForTreeWork = agent => {
    assert.equal(agent, record.agent)
    waiting.resolve()
    return children.promise
  }
  dsh.end(sessionId, 'completed')
  await waiting.promise
  assert.deepEqual(dsh.archived, [])
  assert.equal((await medicalStatus(host)).batches[0].state, 'running')
  assert.equal(dsh.prompts.length, 1)

  const followUp = Promise.withResolvers()
  const idle = Promise.withResolvers()
  record.events.push({ type: 'turn/start', data: { turn: 2 } })
  record.agent.status = 'running'
  record.agent.whenIdle = () => {
    followUp.resolve()
    return idle.promise
  }
  record.resolveIdle = idle.resolve
  dsh.waitForTreeWork = undefined
  children.resolve(true)
  await followUp.promise
  assert.equal(dsh.prompts.length, 1)
  dsh.end(sessionId, 'aborted', 2)
  await promptCount(dsh, 2)
  assert.deepEqual(dsh.archived, [sessionId])
  assert.equal((await medicalStatus(host)).batches[0].state, 'interrupted')
})

testParsing('recovery waits for live child work even with a cached terminal result', async ({ dsh, host, patient }) => {
  const { id } = patient.repository
  await patient.upload('first.pdf', 'one')
  await batchState(host, 0, 'running')
  host.stop()
  const queue = await readQueue(host, id)
  queue.batches[0].terminal = 'interrupted'
  await writeFile(queuePath(host, id), JSON.stringify(queue))
  dsh.end(queue.batches[0].sessionId, 'completed')

  const children = Promise.withResolvers()
  const waiting = Promise.withResolvers()
  dsh.waitForTreeWork = () => {
    waiting.resolve()
    return children.promise
  }
  host.restart()
  await waiting.promise
  assert.equal((await medicalStatus(host)).batches[0].state, 'running')
  dsh.waitForTreeWork = undefined
  children.resolve(true)
  await batchState(host, 0, 'completed')
  assert.equal(dsh.prompts.length, 1)
})

testParsing('medical sessions recover before prompt, after acceptance, while running and after interruption', async ({ dsh, host, patient }) => {
  const { id } = patient.repository
  const create = Promise.withResolvers()
  dsh.beforeCreate = () => create.promise
  await patient.upload('first.pdf', 'one')
  await eventually(() => dsh.creates.length, count => count === 1, 'creation started')
  assert.equal((await patient.upload('first.pdf', 'one')).duplicate, true)
  const original = (await readQueue(host, id)).batches[0]
  host.restart()
  dsh.beforeCreate = () => 'resolved-session'
  create.resolve()
  await promptCount(dsh, 1)
  assert.equal(dsh.creates[1].sessionId, original.sessionId)
  assert.equal(dsh.prompts[0].sessionId, 'resolved-session')
  assert.equal(dsh.prompts[0].requestId, original.requestId)
  await batchState(host, 0, 'running')

  host.restart()
  await host.post(auth, { action: 'status' })
  assert.equal((await medicalStatus(host)).batches[0].state, 'running')
  runMedicalScript(host.local, original.files[0], [{ type: 'lab', name: 'Lab', items: [] }])
  dsh.end('resolved-session', 'completed')
  host.restart()
  assert.equal((await batchState(host, 0, 'completed')).counts.succeeded, 1)
  assert.equal(dsh.prompts.length, 1)

  const admitted = Promise.withResolvers()
  dsh.beforeCreate = undefined
  dsh.afterAcceptance = () => admitted.promise
  await patient.upload('second.pdf', 'two')
  await promptCount(dsh, 2)
  const second = (await readQueue(host, id)).batches[1]
  assert.equal(second.state, 'starting')
  host.restart()
  admitted.resolve()
  dsh.end(second.sessionId, 'interrupted')
  assert.equal((await batchState(host, 1, 'interrupted')).counts.parsing, 1)
  assert.equal(dsh.prompts.length, 2)
})

testParsing('reupload retries interrupted parsing but skips files in the active session', async ({ dsh, host, patient }) => {
  const { id } = patient.repository
  const upload = () => patient.upload('report.pdf', 'report')
  await upload()
  await promptCount(dsh, 1)
  const [name] = getArguments(dsh.prompts[0]).files
  dsh.end(dsh.prompts[0].sessionId, 'interrupted')
  assert.equal((await batchState(host, 0, 'interrupted')).counts.parsing, 1)
  assert.deepEqual(await upload(), { ok: true, duplicate: false, state: 'queued' })
  await promptCount(dsh, 2)
  assert.deepEqual(getArguments(dsh.prompts[1]).files, [name])
  assert.equal((await readQueue(host, id)).files.length, 1)

  assert.deepEqual(await upload(), { ok: true, duplicate: true, state: 'parsing' })
  assert.equal((await readQueue(host, id)).files[0].state, 'parsing')
  await patient.upload('next.pdf', 'next')
  runMedicalScript(host.local, name, [{ type: 'lab', name: 'Lab', items: [] }])
  dsh.end(dsh.prompts[1].sessionId, 'completed')
  await promptCount(dsh, 3)
  assert.deepEqual(getArguments(dsh.prompts[2]).files, [(await readQueue(host, id)).files[1].savedName])
})

testParsing('medical settlement preserves script results and recovers from a session query failure', async ({ dsh, host, patient }) => {
  await patient.upload('first.pdf', 'first')
  await promptCount(dsh, 1)
  await patient.upload('second.pdf', 'second')
  await patient.upload('third.pdf', 'third')
  dsh.end(dsh.prompts[0].sessionId, 'completed')
  await promptCount(dsh, 2)
  const raw = join(host.local, 'raw')
  const [success, failure] = getArguments(dsh.prompts[1]).files
  runMedicalScript(host.local, success, [{ type: 'lab', name: 'Lab', items: [] }])
  runMedicalScript(host.local, failure, [], '无文字')
  assert.deepEqual(await patient.upload('third.pdf', 'third'), { ok: true, duplicate: true, state: 'failed' })
  await rename(raw, `${raw}.saved`)
  await writeFile(raw, 'temporary path error')
  dsh.observeErrors = 1
  dsh.end(dsh.prompts[1].sessionId, 'error')
  const state = await batchState(host, 1, 'interrupted')
  assert.deepEqual(state.counts, { queued: 0, parsing: 1, succeeded: 1, failed: 1 })
  assert.deepEqual((await readRawFiles(host))[failure], { state: 'failed', reason: '无文字' })
  await rm(raw)
  await rename(`${raw}.saved`, raw)
  assert.equal((await patient.upload('second.pdf', 'second')).duplicate, true)
  assert.equal((await patient.upload('third.pdf', 'third')).state, 'queued')
  await promptCount(dsh, 3)
  assert.deepEqual(getArguments(dsh.prompts[2]).files, [failure])
  assert.deepEqual((await readRawFiles(host))[failure], { state: 'parsing' })
})

testParsing('medical sync pauses during archiving, merges edits and excludes raw queue data', async ({ dsh, host, github }) => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: initialTime })
  const { id } = await host.start()
  // 等启动时的医疗索引写入完成，再触发独立的 Git 同步队列。
  await host.post(repo, { action: 'status' })
  vi.advanceTimersByTime(20000)
  await syncState(host, 'idle')
  const baseline = git(github.remotePath, 'rev-list', '--count', 'main')
  await host.post('patients', { action: 'select', key: 'alice' })

  await uploadReport(host, 'empty.pdf', 'empty')
  await promptCount(dsh, 1)
  dsh.end(dsh.prompts[0].sessionId, 'completed')
  await batchState(host, 0, 'completed')

  await uploadReport(host, 'interrupted.pdf', 'interrupted')
  await promptCount(dsh, 2)
  await writeFile(join(host.local, 'users', 'alice', 'partial.json'), 'partial')
  dsh.end(dsh.prompts[1].sessionId, 'aborted')
  await batchState(host, 1, 'interrupted')

  await uploadReport(host, 'normal.pdf', 'normal')
  await promptCount(dsh, 3)
  const [archivedName] = getArguments(dsh.prompts[2]).files
  runMedicalScript(host.local, archivedName, [{ type: 'lab', name: 'Lab', items: [] }])
  await rm(join(host.local, 'users', 'alice', 'report.txt'))
  await writeFile(join(host.local, 'users', 'alice', 'partial.json'), 'complete')
  dsh.end(dsh.prompts[2].sessionId, 'completed')
  await batchState(host, 2, 'completed')
  host.restart()
  await host.post(auth, { action: 'status' })

  await uploadReport(host, 'more.pdf', 'more')
  await promptCount(dsh, 4)
  await writeFile(join(host.local, 'users', 'alice', 'more.json'), 'another report')
  dsh.end(dsh.prompts[3].sessionId, 'completed')
  await batchState(host, 3, 'completed')
  github.mode('hold')
  vi.advanceTimersByTime(20000)
  await eventually(github.pendingResponse, Boolean, 'network push held')
  await uploadReport(host, 'next.pdf', 'next')
  await promptCount(dsh, 5)
  await syncState(host, 'push')
  github.pendingResponse()()
  await eventually(() => github.pushCount(), count => count >= 2, 'archive push')
  assert.equal(Number(git(github.remotePath, 'rev-list', '--count', 'main')), Number(baseline) + 1)
  assert.equal(git(github.remotePath, 'show', 'main:users/alice/partial.json'), 'complete')
  assert.equal(git(github.remotePath, 'show', 'main:users/alice/more.json'), 'another report')
  assert.equal(git(github.remotePath, 'show', `main:users/alice/raw/${archivedName}`), 'normal')
  assert.deepEqual(JSON.parse(git(github.remotePath, 'show', 'main:rawfiles.json'))[archivedName], { state: 'succeeded' })
  assert.equal(git(github.remotePath, 'ls-tree', '-r', '--name-only', 'main', '--', 'parse.json', 'raw', 'users/alice/report.txt'), '')
  github.mode('normal')
  vi.advanceTimersByTime(20000)
  await host.post(repo, { action: 'status' })
  const [nextName] = getArguments(dsh.prompts[4]).files
  assert.equal(JSON.parse(git(github.remotePath, 'show', 'main:rawfiles.json'))[nextName], undefined)
  dsh.end(dsh.prompts[4].sessionId, 'completed')
  await batchState(host, 4, 'completed')
  vi.advanceTimersByTime(20000)
  await syncState(host, 'idle')
  assert.deepEqual(JSON.parse(git(github.remotePath, 'show', 'main:rawfiles.json')), await readRawFiles(host))
})

testParsing('medical queue pauses for patient deletion and both forms of disconnect', async ({ dsh, host, repository }) => {
  const { id } = repository
  await host.post('patients', { action: 'add', key: 'bob', name: 'Bob', operationId: 'add-bob' })
  await host.post('patients', { action: 'select', key: 'alice' })
  await uploadReport(host, 'first.pdf', 'first')
  await promptCount(dsh, 1)
  await uploadReport(host, 'second.pdf', 'second')
  dsh.holdCancel = true
  const deleting = host.post('patients', { action: 'delete', key: 'alice', operationId: 'delete-alice' })
  await eventually(() => dsh.cancellations.length, count => count === 1, 'cancel before deletion')
  const duringDelete = await medicalStatus(host)
  assert.equal(duringDelete.current.key, 'alice')
  assert.equal(duringDelete.counts.queued, 1)
  dsh.end(dsh.prompts[0].sessionId, 'aborted')
  assert.equal((await deleting).current, null)
  assert.equal((await medicalStatus(host)).counts.parsing, 1)
  await assert.rejects(access(join(host.local, 'users', 'alice')), { code: 'ENOENT' })

  const create = Promise.withResolvers()
  dsh.beforeCreate = () => create.promise
  await host.post('patients', { action: 'select', key: 'bob' })
  const withStarting = await batches(host, 2)
  assert.equal(withStarting.batches[1].state, 'starting')
  const disconnecting = host.post(repo, { action: 'disconnect' })
  // Leave the creation outstanding while a separate status request runs.
  await wait(30)
  assert.equal((await medicalStatus(host)).batches[1].state, 'starting')
  create.resolve()
  assert.equal((await disconnecting).ok, true)
  assert.equal(dsh.prompts.length, 1)
  await assert.rejects(access(host.local), { code: 'ENOENT' })
  await assert.rejects(access(queuePath(host, id)), { code: 'ENOENT' })
  assert.equal((await medicalStatus(host)).error, 'bindingChanged')

  dsh.beforeCreate = undefined
  await host.start()
  await host.post('patients', { action: 'select', key: 'alice' })
  await uploadReport(host, 'fresh.pdf', 'fresh')
  await promptCount(dsh, 2)
  const removingPat = host.post(auth, { action: 'disconnect' })
  await eventually(() => dsh.cancellations.length, count => count === 2, 'cancel before PAT removal')
  assert.equal((await medicalStatus(host)).counts.parsing, 1)
  dsh.end(dsh.prompts[1].sessionId, 'aborted')
  assert.equal((await removingPat).login, null)
  assert.equal(dsh.sessions.size, 3)
})

test('installed archive script compresses JPEG, handles retries and preserves other files', async ({ host, patient }) => {
  const { default: sharp } = await import('sharp')
  const source = join(host.local, 'raw')
  const archive = join(host.local, 'users', 'alice', 'raw')
  await mkdir(source, { recursive: true })
  const reports = [{ type: 'lab', name: 'Lab', items: [] }]
  const jpeg = await sharp({ create: { width: 3072, height: 1536, channels: 3, background: 'white' } })
    .withMetadata({ orientation: 6 }).jpeg().toBuffer()
  const run = name => runMedicalScript(host.local, name, reports)
  const file = 'report.JPG'
  await writeFile(join(source, file), jpeg)
  run(file)
  const result = await readFile(join(archive, file))
  assert.ok(result.length < jpeg.length)
  const meta = await sharp(result).metadata()
  assert.deepEqual([meta.width, meta.height, meta.exif], [1024, 2048, undefined])

  await writeFile(join(source, file), jpeg)
  run(file)
  assert.equal(JSON.parse(await readFile(join(host.local, 'users', 'alice', 'lab.json'), 'utf8')).length, 1)
  await writeFile(join(source, file), 'conflicting upload')
  assert.throws(() => run(file), /同名文件已归档/)
  assert.deepEqual(await readFile(join(archive, file)), result)

  const crop = { left: 0.25, top: 0, right: 0.75, bottom: 0.5 }
  const cropped = async (name, bytes, box) => {
    await writeFile(join(source, name), bytes)
    runMedicalScript(host.local, name, reports, undefined, box)
    const { width, height, format } = await sharp(join(archive, name)).metadata()
    return [width, height, format]
  }
  // 转正后为 1536 × 3072，先缩放再裁剪会错误地得到 512 × 1024。
  assert.deepEqual(await cropped('crop.jpg', jpeg, crop), [768, 1536, 'jpeg'])
  assert.deepEqual(await cropped('invalid.jpg', jpeg, { ...crop, right: 0 }), [1024, 2048, 'jpeg'])
  for (const format of ['png', 'webp']) {
    const bytes = await sharp(jpeg).resize(100, 50).toFormat(format).toBuffer()
    assert.deepEqual(await cropped(`crop.${format}`, bytes, crop), [50, 25, format])
  }

  const small = await sharp(jpeg).resize(16).jpeg({ quality: 20 }).toBuffer()
  for (const [name, bytes] of [['small.jpeg', small], ['broken.jpg', Buffer.from('invalid')], ['scan.png', jpeg]]) {
    await writeFile(join(source, name), bytes)
    run(name)
    assert.deepEqual(await readFile(join(archive, name)), bytes)
  }
})
