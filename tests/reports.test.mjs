import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { access, link, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { JSONL } from '../src_host/templates/repo/scripts/tools.mts'
import { test } from './fixtures.mjs'

const medical = 'medical'
const startTime = '2025-12-01 08:30'

test('JSONL keeps nested values on the same line and parses standard JSON arrays', () => {
  const records = [{ id: 1, children: [{ name: '小明' }, { name: '小红' }] }, { id: 2, children: [] }]
  const text = JSONL.stringify(records)
  assert.equal(text, '[\n{"id":1,"children":[{"name":"小明"},{"name":"小红"}]},\n{"id":2,"children":[]}\n]')
  assert.equal(JSONL.parse, JSON.parse)
  assert.deepEqual(JSONL.parse(text), records)
  assert.equal(JSONL.stringify([]), '[]')
})

test('medical archive resolves the report patient and recovers interrupted writes', async ({ root }) => {
  const script = new URL('../src_host/templates/repo/.agents/skills/health-parse-files/scripts/update_health.mts', import.meta.url).pathname
  await mkdir(join(root, 'raw'))
  await writeFile(join(root, 'user.json'), JSON.stringify([{ key: 'alice', name: 'Alice' }, { key: 'bob', name: 'Bob' }]))
  function run(raw, reports, ...options) {
    return execFileSync(process.execPath, [script, '--raw', raw, '--reports', JSON.stringify(reports),
      '--curr-patient-key', 'alice', '--curr-patient-name', 'Alice', ...options], { cwd: root, stdio: 'pipe' })
  }
  const indexPath = join(root, 'rawfiles.json')
  const readIndex = () => readFile(indexPath, 'utf8').then(JSON.parse)
  await writeFile(join(root, 'raw', 'identified.pdf'), 'identified')
  assert.throws(() => run('identified.pdf', [{ type: 'self', content: '腹痛' }]), /type 无效/)
  run('identified.pdf', [
    { type: 'lab', name: 'Blood test', patientName: 'Bob', items: [] },
    { type: 'lab', name: 'Second test', patientName: 'Alice', items: [] },
  ])
  const lab = await readFile(join(root, 'users', 'bob', 'lab.json'), 'utf8')
  const records = JSON.parse(lab)
  assert.equal(records[0].patientKey, 'bob')
  assert.equal(lab, JSONL.stringify(records) + '\n')
  assert.equal(await readFile(join(root, 'users', 'bob', 'raw', 'identified.pdf'), 'utf8'), 'identified')
  await assert.rejects(access(join(root, 'raw', 'identified.pdf')), { code: 'ENOENT' })
  assert.deepEqual((await readIndex())['identified.pdf'], { state: 'succeeded' })

  await writeFile(join(root, 'raw', 'unreadable.png'), 'unreadable')
  assert.throws(() => run('unreadable.png', []))
  await access(join(root, 'raw', 'unreadable.png'))
  run('unreadable.png', [], '--reason', '无文字')
  await assert.rejects(access(join(root, 'raw', 'unreadable.png')), { code: 'ENOENT' })
  assert.deepEqual((await readIndex())['unreadable.png'], { state: 'failed', reason: '无文字' })

  await writeFile(join(root, 'raw', 'unmatched.pdf'), 'unmatched')
  run('unmatched.pdf', [{ type: 'lab', name: 'Lab', patientName: 'Unknown', items: [] }])
  await assert.rejects(access(join(root, 'raw', 'unmatched.pdf')), { code: 'ENOENT' })
  assert.deepEqual((await readIndex())['unmatched.pdf'], { state: 'failed', reason: '患者不匹配' })

  const file = 'resumable.png'
  const patientFolder = join(root, 'users', 'alice')
  await mkdir(join(patientFolder, 'raw'), { recursive: true })
  await writeFile(join(root, 'raw', file), 'resumable')
  await link(join(root, 'raw', file), join(patientFolder, 'raw', file))
  const report = { type: 'lab', name: 'Lab', items: [] }
  await writeFile(join(patientFolder, 'lab.json'), JSON.stringify([{ ...report, patientKey: 'alice', patientName: 'Alice', rawFile: file }]))
  await writeFile(join(patientFolder, 'exam.json'), 'invalid')
  const reports = [report, { type: 'exam', name: 'Exam', patientName: 'Bob', resView: 'finding' }]
  assert.throws(() => run(file, reports))
  await access(join(root, 'raw', file))
  await rm(join(patientFolder, 'exam.json'))

  run(file, reports)
  assert.equal(JSON.parse(await readFile(join(patientFolder, 'lab.json'), 'utf8')).length, 1)
  assert.equal(JSON.parse(await readFile(join(patientFolder, 'exam.json'), 'utf8'))[0].patientName, 'Alice')
  await assert.rejects(access(join(root, 'raw', file)), { code: 'ENOENT' })
  assert.deepEqual((await readIndex())[file], { state: 'succeeded' })
  run(file, reports)
  assert.equal(JSON.parse(await readFile(join(patientFolder, 'lab.json'), 'utf8')).length, 1)
})

test('reports follow the selected patient and preserve archive order and duplicates', async ({ host }) => {
  const read = () => host.post(medical, { action: 'reports', patientKey: 'bob' })
  assert.equal((await read()).error, 'bindingChanged')
  const { id } = await host.start()
  assert.equal((await read()).error, 'patientMissing')
  await host.post('patients', { action: 'select', key: 'alice' })
  const dir = join(host.local, 'users', 'alice')
  await rm(dir, { recursive: true })
  const expected = { ok: true, bindingId: id, patientKey: 'alice', reports: [] }
  assert.deepEqual(await read(), expected)
  await mkdir(dir)
  const lab = { type: 'lab', name: 'A', date: '2026-12-15', rawFile: 'a.pdf', items: [] }
  expected.reports.push(lab, { ...lab, items: [{ name: 'B', result: '<0.01' }] })
  await writeFile(join(dir, 'lab.json'), JSON.stringify(expected.reports))
  assert.deepEqual(await read(), expected)
  for (const type of ['exam', 'record', 'prescription']) {
    const report = { type, name: type, patientKey: 'alice' }
    await writeFile(join(dir, type + '.json'), JSON.stringify([report]))
    expected.reports.push(report)
  }
  assert.deepEqual(await read(), expected)
})

test('reports reject corrupt archives, mismatched patients and symlinks without partial results', async ({ host, patient }) => {
  const dir = join(host.local, 'users', 'alice')
  const path = join(dir, 'exam.json')
  const fails = async () => {
    const { stack, ...result } = await host.post(medical, { action: 'reports' })
    assert.deepEqual(result, { ok: false, error: 'reportsReadFailed' })
    assert.match(stack, /readReports/)
  }
  await writeFile(join(dir, 'lab.json'), '[{"type":"lab","items":[]}]')
  for (const json of ['[', '{}', '[null]', '[{"type":"lab"}]', '[{"type":"exam","patientKey":"bob"}]']) {
    await writeFile(path, json)
    await fails()
  }
  await rm(path)
  await symlink(join(host.local, 'missing'), path)
  await fails()
  await rm(dir, { recursive: true })
  await symlink(host.local, dir)
  await fails()
})

test('department tags use short names and keep labels within three to four characters', async () => {
  const { shortDepartment } = await import('../src_client/views/reports/const.ts')
  assert.equal(shortDepartment('皮肤科门诊'), '皮肤科')
  assert.equal(shortDepartment('风湿免疫科'), '风湿免疫')
  assert.equal(shortDepartment('心血管科'), '心血管')
  assert.equal(shortDepartment('内分泌科门诊'), '内分泌')
  assert.equal(shortDepartment('耳鼻咽喉科'), '耳鼻喉')
  assert.equal(shortDepartment('神经内科'), '神内科')
  assert.equal(shortDepartment('血管外科'), '血管外科')
  assert.equal(shortDepartment('心血管内科专家门诊（东院）'), '心内科')
  assert.equal(shortDepartment('眼科门诊'), '眼科门诊')
  assert.equal(shortDepartment('  '), '')
  for (const name of ['眼科', '内分泌科', '运动医学中心']) {
    const label = shortDepartment(name)
    assert.ok(label.length >= 3 && label.length <= 4)
  }
})

test('installed self input script appends mixed records and checks the batch before writing', async ({ host, patient }) => {
  const script = '.agents/skills/health-self-input/scripts/update_self.ts'
  const run = (reports, key = 'alice') => execFileSync(process.execPath, [
    script, '--patient-key', key, '--reports', JSON.stringify(reports),
  ], { cwd: host.local, stdio: 'pipe' })
  const self = { type: 'self', startTime, content: '腹痛' }
  const diet = { type: 'diet', time: startTime, content: '面包', site: '家' }
  const directory = join(host.local, 'users', 'alice')
  const read = name => readFile(join(directory, name), 'utf8')
  run([self, diet, { ...self, endTime: startTime, content: '  已缓解  ' }])
  run([{ ...self, endTime: null }])
  const text = await read('self.json')
  const records = JSON.parse(text)
  assert.deepEqual(records.map(r => r.content), ['腹痛', '已缓解', '腹痛'])
  assert.equal(records[1].endTime, startTime)
  assert.equal(records[2].endTime, null)
  assert.equal(new Set(records.map(r => r.id)).size, 3)
  assert.match(records[0].createdAt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
  assert.equal(text, JSONL.stringify(records) + '\n')
  const [meal] = JSON.parse(await read('diet.json'))
  assert.ok(meal.id)
  assert.deepEqual(meal, { ...diet, id: meal.id })
  assert.throws(() => run([self], 'missing'), /患者不匹配/)
  assert.throws(() => run([self, { ...diet, time: '2025-02-30 08:30' }]), /饮食时间无效/)
  assert.throws(() => run([{ ...self, endTime: '2025-12-01 08:00' }]), /自述时间无效/)
  await writeFile(join(directory, 'diet.json'), '{}')
  assert.throws(() => run([self, diet]), /JSON 数组/)
  assert.equal(await read('self.json'), text)
})

test('self-reports preserve duplicates, identity and a cleared end time for the current patient', async ({ host, patient }) => {
  const change = input => host.post(medical, { action: 'change-report', type: 'self', patientKey: 'alice', ...input })
  const add = data => change({ op: 'add', data: { content: '  腹痛  ', startTime, ...data } })
  const update = (id, data) => change({ op: 'update', id, data })
  const dir = join(host.local, 'users', 'alice')
  await rm(dir, { recursive: true })
  const [first, second] = await Promise.all([add({ endTime: startTime }), add({})])
  assert.equal(first.ok, true, JSON.stringify(first))
  assert.equal(second.ok, true)
  const { id, createdAt } = first.report
  assert.ok(id)
  assert.match(createdAt, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
  assert.notEqual(id, second.report.id)
  assert.equal(first.report.content, '腹痛')
  assert.equal(first.report.startTime, startTime)
  assert.equal(first.report.endTime, startTime)
  const editedContent = await update(id, { content: '  胃痛\n' })
  assert.deepEqual(editedContent.report, { ...first.report, content: '胃痛' })
  const updated = await update(id, { endTime: null })
  assert.deepEqual(updated.report, { id, createdAt, type: 'self', startTime, endTime: null, content: '胃痛' })
  const read = async () => (await host.post(medical, { action: 'reports' })).reports
  assert.deepEqual(new Set(await read()), new Set([updated.report, second.report]))
  const remove = () => change({ op: 'delete', id })
  assert.equal((await remove()).ok, true)
  assert.equal((await remove()).error, 'reportMissing')
  assert.equal((await update(id, {})).error, 'reportMissing')
  assert.deepEqual(await read(), [second.report])
  const path = join(dir, 'self.json')
  assert.equal(await readFile(path, 'utf8'), JSONL.stringify([second.report]) + '\n')
  await writeFile(path, JSON.stringify([second.report], null, 2))
  const edited = await update(second.report.id, { content: '第一行\n第二行' })
  assert.equal(await readFile(path, 'utf8'), JSONL.stringify([edited.report]) + '\n')
  assert.deepEqual(await read(), [edited.report])
})

test('self-report writes reject invalid input, stale patient selection and unsafe files', async ({ host, patient }) => {
  const save = (data, patientKey = 'alice') => host.post(medical, {
    action: 'change-report', op: 'add', type: 'self', patientKey, data: { content: '症状', ...data },
  })
  for (const data of [{}, { startTime: 0 }, { startTime: null }, { startTime, content: 1 }]) {
    assert.equal((await save(data)).error, 'reportInvalid')
  }
  assert.equal((await save({ startTime }, 'bob')).error, 'patientMissing')
  const path = join(host.local, 'users', 'alice', 'self.json')
  await writeFile(path, 'null')
  assert.equal((await save({ startTime })).error, 'reportWriteFailed')
  assert.equal(await readFile(path, 'utf8'), 'null')
  await rm(path)
  await symlink(join(host.local, 'user.json'), path)
  assert.equal((await save({ startTime })).error, 'reportWriteFailed')
})

test('file report metadata selects titles and doctors by type', async () => {
  const { reportMeta, getReportDept } = await import('../src_client/views/reports/reportModel.ts')
  const record = { type: 'record', signDr: '签名医生', diags: ['甲', '乙'] }
  assert.equal(reportMeta.record.getTitle(record), '甲、乙')
  assert.equal(reportMeta.record.getDoctor(record), '签名医生')
  assert.equal(reportMeta.exam.getDoctor({ examiner: '检查医生' }), '检查医生')
  assert.equal(reportMeta.prescription.getTitle({ items: [{ name: '药品' }] }), '药品')
  assert.equal(getReportDept({ dept: ' ', orderDept: ' 内科 ' }), '内科')
})

test('self-report filtering and sorting use only the start time', async () => {
  const { prepareReports, matchesRange } = await import('../src_client/views/reports/reportModel.ts')
  const time = (day, hour = 0) => `2026-12-${day} ${String(hour).padStart(2, '0')}:00`
  const row = { type: 'self', createdAt: time(15) }
  const rows = prepareReports([
    { ...row, startTime: time(10, 8), endTime: time(13) },
    { ...row, startTime: time(12, 9), endTime: time(12, 10) },
    { ...row, startTime: time(11, 8), endTime: null },
    { type: 'record', visitedAt: '2026-12-14' },
  ])
  assert.deepEqual(rows.map(item => item.time.text), [
    '26-12-14', '26-12-12 09:00 ~ 10:00', '26-12-11 08:00', '26-12-10 08:00 ~ 26-12-13 00:00',
  ])
  const day = new Date(2026, 11, 11)
  assert.deepEqual(rows.map(item => matchesRange(item.time, [day, day])), [false, false, true, false])
  assert.ok(rows.every(item => matchesRange(item.time, null)))
})

test('diet is opt-in and follows meal time for sorting and date filters', async () => {
  const { reportTypes, defaultReportTypes, prepareReports, matchesRange } = await import('../src_client/views/reports/reportModel.ts')
  assert.deepEqual(defaultReportTypes, ['lab', 'exam', 'record', 'prescription', 'self'])
  assert.deepEqual(reportTypes, [...defaultReportTypes, 'diet'])
  const rows = prepareReports([
    { type: 'self', startTime },
    { type: 'diet', time: '2025-12-01 09:00' },
    { type: 'exam', date: '2025-12-02' },
  ])
  assert.deepEqual(rows.map(row => row.time.text), ['25-12-02', '25-12-01 09:00', '25-12-01 08:30'])
  const day = new Date(2025, 11, 1)
  assert.deepEqual(rows.map(row => matchesRange(row.time, [day, day])), [false, true, true])
})

test('diet deletion targets only the selected patient and meal', async ({ host, patient }) => {
  const dir = join(host.local, 'users', 'alice')
  const path = join(dir, 'diet.json')
  const meal = { type: 'diet', id: 'a', time: startTime, content: '面包' }
  const other = { ...meal, id: 'b', site: '家' }
  const self = { type: 'self', id: meal.id, startTime, createdAt: startTime, content: '腹痛' }
  const read = async () => (await host.post(medical, { action: 'reports' })).reports
  const remove = patientKey => host.post(medical, { action: 'change-report', op: 'delete', type: 'diet', patientKey, id: meal.id })
  await writeFile(path, JSONL.stringify([meal, other]))
  assert.deepEqual(await read(), [meal, other])
  await writeFile(join(dir, 'self.json'), JSONL.stringify([self]))
  assert.equal((await remove('bob')).error, 'patientMissing')
  assert.equal((await remove('alice')).ok, true)
  assert.equal((await remove('alice')).error, 'reportMissing')
  assert.deepEqual(await read(), [self, other])
  await writeFile(path, JSONL.stringify([self]))
  assert.equal((await remove('alice')).error, 'reportWriteFailed')
  assert.equal(await readFile(path, 'utf8'), JSONL.stringify([self]))
})

test('diet patches preserve omitted fields and reject identity changes and invalid data', async ({ host, patient }) => {
  const change = input => host.post(medical, { action: 'change-report', type: 'diet', patientKey: 'alice', ...input })
  const data = { time: startTime, content: '面包' }
  const { report } = await change({ op: 'add', data })
  const { id } = report
  assert.ok(id)
  assert.deepEqual(report, { type: 'diet', id, ...data })
  const update = data => change({ op: 'update', id, data })
  assert.deepEqual((await update({ site: '家' })).report, { ...report, site: '家' })
  for (const patch of [null, [], 'x', { id: 'other' }, { type: 'self' }, { createdAt: startTime },
    { endTime: startTime }, { time: null }, { site: 1 }, { content: null }]) {
    assert.equal((await update(patch)).error, 'reportInvalid')
  }
  assert.equal((await change({ op: 'unknown', id, data })).error, 'reportInvalid')
  assert.equal((await host.post(medical, { action: 'delete', type: 'diet', patientKey: 'alice', id })).error, 'medicalFileInvalid')
  assert.equal((await change({ op: 'delete', type: 'lab', id })).error, 'reportInvalid')
  assert.equal((await change({ op: 'update', data })).error, 'reportInvalid')
  const read = async () => (await host.post(medical, { action: 'reports' })).reports
  assert.deepEqual(await read(), [{ ...report, site: '家' }])
  const cleared = { ...report, site: null }
  assert.deepEqual((await update({ site: null })).report, cleared)
  assert.deepEqual(await read(), [cleared])
})
