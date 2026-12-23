import assert from 'node:assert/strict'
import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { http } from 'msw'
import { server } from './helpers/github.mjs'
import { vi } from 'vitest'
import { auth, repo } from './helpers/host.mjs'
import { git } from './helpers/git.mjs'
import { test, testEmptyRepo, testMissingRepo, eventually, syncState, readSyncEvent, initialTime } from './fixtures.mjs'

testEmptyRepo('SSE streams sync phases, restores snapshots and releases aborted connections', async ({ host, github }) => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: initialTime })
  github.mode('hold')
  const { id } = await host.start()
  const controller = new AbortController()
  const response = await fetch('api/dsh-health/client/push', { signal: controller.signal })
  assert.equal(response.headers.get('content-type'), 'text/event-stream')
  const reader = response.body.getReader()
  assert.deepEqual(await readSyncEvent(reader), { status: 'idle' })
  vi.advanceTimersByTime(0)
  assert.deepEqual(await readSyncEvent(reader), { status: 'commit' })
  assert.deepEqual(await readSyncEvent(reader), { status: 'push' })
  await eventually(github.pendingResponse, Boolean, 'first push held')
  await syncState(host, id, 'push')
  github.pendingResponse()()
  assert.deepEqual(await readSyncEvent(reader), { status: 'idle' })
  controller.abort()
  assert.equal((await reader.read()).done, true)
})

testMissingRepo('installation diagnostics survive creation and retry of an empty repository', async ({ root, host, github }) => {
  await writeFile(join(root, 'pnpm'), `#!/bin/sh
echo ERR_PNPM_FETCH
echo "registry unreachable" >&2
exit 7
`)
  await host.post(auth, { action: 'authorize', pat: 'test_pat' })
  for (const action of ['create', 'download']) {
    const result = await host.post(repo, { action, fullName: 'tester/health' })
    assert.equal(result.error, 'repoInstallFailed')
    assert.match(result.stack, /Caused by: Error: Command failed: pnpm install/)
    assert.match(result.detail, /code: 7/)
    assert.match(result.detail, /pnpm install/)
    assert.match(result.detail, /ERR_PNPM_FETCH/)
    assert.match(result.detail, /registry unreachable/)
    assert.equal(github.pushCount(), 0)
  }
})

testMissingRepo('private initialization, leading and trailing sync, no-op and persisted retries', async ({ host, github }) => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: new Date(2026, 11, 1, 11, 5).getTime() })
  assert.equal((await host.post(auth, { action: 'status' })).login, null)
  assert.equal((await host.post(auth, { action: 'authorize', pat: 'bad_pat' })).error, 'invalidPat')
  assert.equal((await host.post(auth, { action: 'authorize', pat: 'test_pat' })).login, 'tester')
  assert.equal((await host.post(repo, { action: 'status' })).repository, null)
  assert.equal((await host.post(repo, { action: 'find' })).available, false)

  // Block the first local initialization after GitHub has accepted creation.
  const checkout = join(host.repositories, 'health_2612011105')
  const legacy = join(host.repositories, 'health')
  await mkdir(legacy, { recursive: true })
  await writeFile(checkout, 'temporary obstruction')
  assert.equal((await host.post(repo, { action: 'create' })).ok, false)
  await assert.rejects(access(legacy), { code: 'ENOENT' })
  await rm(checkout)

  // GitHub now advertises the empty repository for download.
  host.restart()
  const repository = await host.start('download')
  const { id } = repository
  assert.equal(repository.localProjectPath, checkout)
  await access(join(checkout, 'node_modules/sharp'))
  const installArgs = (await readFile(join(checkout, 'node_modules/install-args'), 'utf8')).trim().split(' ')
  assert.ok(installArgs.includes('--registry=https://registry.npmmirror.com/'))
  assert.ok(installArgs.includes('--lockfile=false'))
  assert.equal(github.createCount(), 1)
  assert.equal(github.pushCount(), 0)
  for (const [file, source] of [['.gitignore', 'gitignore.template'], ['rawfiles.json', 'rawfiles.json'], ['user.json', 'user.json']]) {
    const template = new URL(`../src_host/templates/repo/${source}`, import.meta.url)
    assert.deepEqual(await readFile(join(host.local, file)), await readFile(template))
  }
  await assert.rejects(access(join(host.local, 'gitignore.template')), { code: 'ENOENT' })
  assert.equal(git(host.local, 'check-ignore', 'raw/report.pdf'), 'raw/report.pdf')
  assert.equal(git(host.local, 'check-ignore', 'node_modules/sharp'), 'node_modules/sharp')
  assert.equal(git(host.local, 'check-ignore', 'pnpm-lock.yaml'), 'pnpm-lock.yaml')
  assert.throws(() => git(host.local, 'check-ignore', 'users/alice/raw/report.pdf'), { status: 1 })
  assert.deepEqual(await host.post('patients', { action: 'list' }), { ok: true, bindingId: id, patients: [], current: null })
  github.mode('hold')
  vi.advanceTimersByTime(0)
  await eventually(github.pendingResponse, Boolean, 'first push reached remote')
  await syncState(host, id, 'push')
  assert.equal(github.pushCount(), 1)
  assert.equal(git(github.remotePath, 'rev-list', '--count', 'main'), '1')
  assert.equal(git(github.remotePath, 'show', 'main:.gitignore'),
    (await readFile(new URL('../src_host/templates/repo/gitignore.template', import.meta.url), 'utf8')).trim())
  assert.ok(JSON.parse(git(github.remotePath, 'show', 'main:package.json')).dependencies.sharp)
  assert.equal(git(github.remotePath, 'show', 'main:rawfiles.json'), '{}')
  assert.deepEqual(JSON.parse(git(github.remotePath, 'show', 'main:user.json')), [])

  const add = (key, operationId = key) => host.post('patients', { action: 'add', key, name: key, operationId })
  vi.advanceTimersByTime(5000)
  assert.equal((await add('alice')).ok, true)
  vi.advanceTimersByTime(5000)
  assert.equal((await add('bob')).ok, true)
  vi.advanceTimersByTime(9000)
  assert.equal((await add('cara')).ok, true)
  assert.equal((await add('dina')).ok, true)
  assert.doesNotMatch(git(github.remotePath, 'show', 'main:user.json'), /dina/)
  github.mode('normal')
  github.pendingResponse()()
  await syncState(host, id, 'pending')
  assert.equal(github.pushCount(), 1)
  vi.advanceTimersByTime(1000)
  await syncState(host, id, 'idle')
  assert.equal(github.pushCount(), 2)
  assert.deepEqual(JSON.parse(git(github.remotePath, 'show', 'main:user.json')).map(item => item.key), ['alice', 'bob', 'cara', 'dina'])
  assert.equal(git(host.local, 'status', '--porcelain'), '')

  assert.equal((await add('dina')).patients.length, 4)
  await host.post('patients', { action: 'rename', key: 'dina', name: 'temporary', operationId: 'rename-a' })
  await host.post('patients', { action: 'rename', key: 'dina', name: 'dina', operationId: 'rename-b' })
  vi.advanceTimersByTime(20000)
  await syncState(host, id, 'idle')
  assert.equal(github.pushCount(), 2)

  vi.advanceTimersByTime(20000)
  github.mode({ path: '/git-receive-pack', status: 503 })
  await add('erin')
  vi.advanceTimersByTime(0)
  assert.equal((await syncState(host, id, 'error')).error, 'syncPushFailed')
  host.restart()
  await host.post(auth, { action: 'status' })
  assert.equal((await syncState(host, id, 'error')).error, 'syncPushFailed')
  assert.equal((await host.post('patients', { action: 'list' })).patients.length, 5)
  await syncState(host, id, 'error')
  assert.equal((await host.post('sync', { action: 'retry' })).ok, true)
  github.mode('lost')
  vi.advanceTimersByTime(0)
  assert.equal((await syncState(host, id, 'error')).error, 'syncPushFailed')
  assert.equal(git(github.remotePath, 'rev-list', '--count', 'main'), '3')
  assert.equal(github.pushCount(), 4)
  await host.post('sync', { action: 'retry', bindingId: id })
  github.mode('normal')
  vi.advanceTimersByTime(20000)
  await syncState(host, id, 'idle')
  assert.equal(github.pushCount(), 4)
  assert.equal(git(host.local, 'status', '--porcelain'), '')

  await add('faye')
  host.restart()
  await host.post(auth, { action: 'status' })
  await syncState(host, id, 'pending')
  vi.advanceTimersByTime(0)
  await syncState(host, id, 'idle')
  assert.match(git(github.remotePath, 'show', 'main:user.json'), /faye/)

  await add('gail')
  const parent = git(github.remotePath, 'rev-parse', 'main')
  const remoteUpdate = git(github.remotePath, 'commit-tree', 'main^{tree}', '-p', parent, '-m', 'Independent remote commit')
  git(github.remotePath, 'update-ref', 'refs/heads/main', remoteUpdate)
  vi.advanceTimersByTime(20000)
  assert.equal((await syncState(host, id, 'error')).error, 'syncConflict')
  assert.equal(git(github.remotePath, 'rev-parse', 'main'), remoteUpdate)
  assert.equal((await host.post('patients', { action: 'list' })).patients.at(-1).key, 'gail')
})

testEmptyRepo('slow push keeps later edits in one batch and starts it without another delay', async ({ host, github }) => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: initialTime })
  github.mode('hold')
  const { id } = await host.start()
  vi.advanceTimersByTime(0)
  await eventually(github.pendingResponse, Boolean, 'first push held')
  const first = git(host.local, 'rev-parse', 'HEAD')
  const add = key => host.post('patients', { action: 'add', key, name: key, operationId: key })
  assert.equal((await add('alice')).ok, true)
  await vi.advanceTimersByTimeAsync(35000)
  assert.equal((await add('bob')).ok, true)
  assert.equal(git(host.local, 'rev-parse', 'HEAD'), first)
  assert.equal(github.pushCount(), 1)
  await syncState(host, id, 'push')

  github.mode('normal')
  github.pendingResponse()()
  await syncState(host, id, 'idle')
  assert.equal(github.pushCount(), 2)
  assert.equal(git(github.remotePath, 'rev-list', '--count', 'main'), '2')
  assert.deepEqual(JSON.parse(git(github.remotePath, 'show', 'main:user.json')).map(item => item.key), ['alice', 'bob'])
})

testEmptyRepo('retry recognizes a manual push containing the failed batch', async ({ host, github }) => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: initialTime })
  const { id } = await host.start()
  vi.advanceTimersByTime(20000)
  await syncState(host, id, 'idle')

  github.mode({ path: '/git-receive-pack', status: 503 })
  await host.post('patients', { action: 'add', key: 'alice', name: 'Alice', operationId: 'alice' })
  vi.advanceTimersByTime(20000)
  assert.equal((await syncState(host, id, 'error')).error, 'syncPushFailed')
  git(host.local, 'commit', '--allow-empty', '-m', 'manual push')
  git(host.local, 'push', github.remotePath, 'main')
  const pushes = github.pushCount()
  github.mode('normal')
  await host.post('sync', { action: 'retry', bindingId: id })
  vi.advanceTimersByTime(20000)
  await syncState(host, id, 'idle')
  assert.equal(github.pushCount(), pushes)
  assert.equal(git(host.local, 'rev-parse', 'HEAD'), git(github.remotePath, 'rev-parse', 'main'))
})

testMissingRepo('create rechecks a pending repository that disappeared from GitHub', async ({ host, github }) => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 1, 11, 5).getTime() })
  await host.post(auth, { action: 'authorize', pat: 'test_pat' })
  const checkout = join(host.repositories, 'health_2612011105')
  await mkdir(host.repositories, { recursive: true })
  await writeFile(checkout, 'temporary obstruction')
  assert.equal((await host.post(repo, { action: 'create' })).error, 'repoLocalError')
  assert.equal(github.createCount(), 1)
  assert.equal(host.credentials().initializing.fullName, 'tester/health')
  await rm(checkout)
  await github.removeRemote()

  assert.equal((await host.post(repo, { action: 'download', fullName: 'tester/health' })).error, 'repoAccessDenied')
  github.mode({ path: '/info/refs', status: 503 })
  server.use(http.get('https://registry.npmmirror.com/-/ping', () => Response.error()))
  const repository = await host.start('create')
  assert.doesNotMatch(await readFile(join(checkout, 'node_modules/install-args'), 'utf8'), /--registry/)
  assert.equal(github.createCount(), 2)
  assert.equal(repository.localProjectPath, checkout)
  await access(join(checkout, 'node_modules/sharp'))
  assert.equal(repository.branch, 'main')
  assert.equal(git(checkout, 'symbolic-ref', 'HEAD'), 'refs/heads/main')
  await access(join(checkout, '.agents/skills/health-parse-files/SKILL.md'))
})

testEmptyRepo('Host startup installs current skill templates and syncs the latest working tree', async ({ host, github }) => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: initialTime })
  const { id } = await host.start()
  vi.advanceTimersByTime(20000)
  await syncState(host, id, 'idle')

  const skill = '.agents/skills/health-parse-files/'
  const instructions = `${skill}SKILL.md`
  const script = `${skill}scripts/update_health.mts`
  const schema = 'types/health.ts'
  const reference = `${skill}references/crop.md`
  const currentReference = await readFile(new URL(`../src_host/templates/repo/${reference}`, import.meta.url), 'utf8')
  const currentInstructions = await readFile(join(host.local, instructions), 'utf8')
  const currentScript = await readFile(join(host.local, script), 'utf8')
  const currentSchema = await readFile(new URL('../src_host/templates/repo/types/health.ts', import.meta.url), 'utf8')
  assert.equal(await readFile(join(host.local, schema), 'utf8'), currentSchema)

  await writeFile(join(host.local, instructions), 'Older instructions\n')
  await writeFile(join(host.local, script), '// Older script\n')
  await mkdir(join(host.local, 'obsolete'))
  await writeFile(join(host.local, 'obsolete/note.txt'), 'remove me')
  git(host.local, 'add', instructions, script, 'obsolete')
  git(host.local, 'rm', schema, reference)
  git(host.local, 'commit', '-m', 'Older skill templates')
  git(host.local, 'push', github.remotePath, 'main')
  await rm(join(host.local, 'obsolete'), { recursive: true })
  await writeFile(join(host.local, 'node_modules/ignored.txt'), 'ignored')
  // A prior startup may have installed a file before recording it for sync.
  await writeFile(join(host.local, script), currentScript)
  await writeFile(join(host.local, 'unrelated.txt'), 'staged version')
  git(host.local, 'add', 'unrelated.txt')

  host.restart()
  await syncState(host, id, 'pending')
  assert.equal(await readFile(join(host.local, instructions), 'utf8'), currentInstructions)
  assert.equal(await readFile(join(host.local, schema), 'utf8'), currentSchema)
  host.restart()
  await syncState(host, id, 'pending')
  await writeFile(join(host.local, 'unrelated.txt'), 'latest version at sync time')
  vi.advanceTimersByTime(20000)
  await syncState(host, id, 'idle')
  assert.equal(git(github.remotePath, 'show', `main:${instructions}`), currentInstructions.trim())
  assert.equal(git(github.remotePath, 'show', `main:${script}`), currentScript.trim())
  assert.equal(git(github.remotePath, 'show', `main:${reference}`), currentReference.trim())
  assert.equal(git(github.remotePath, 'show', `main:${schema}`), currentSchema.trim())
  assert.equal(git(host.local, 'status', '--porcelain'), '')
  assert.equal(git(github.remotePath, 'ls-tree', '-r', 'main', '--', 'obsolete', 'node_modules'), '')
  assert.equal(git(github.remotePath, 'show', 'main:unrelated.txt'), 'latest version at sync time')
  assert.equal(github.pushCount(), 2)

  host.restart()
  await syncState(host, id, 'idle')
  vi.advanceTimersByTime(20000)
  assert.equal(github.pushCount(), 2)
})

test('restart ignores the old throttle window and resumes the persisted batch immediately', async ({ host, github }) => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: initialTime })
  const { id } = await host.start()
  vi.advanceTimersByTime(20000)
  await syncState(host, id, 'idle')

  const file = join(host.local, 'notes.txt')
  await writeFile(file, 'latest version')
  host.stop()
  const syncPath = join(host.local, '.git', 'dsh-health', 'sync.json')
  await writeFile(syncPath, JSON.stringify({
    bindingId: id, lastStart: Date.now(),
    active: { due: Date.now() },
    pending: { due: Date.now() + 20000 },
  }))
  host.restart()
  await syncState(host, id, 'pending')
  vi.advanceTimersByTime(0)
  await eventually(() => git(github.remotePath, 'ls-tree', '-r', '--name-only', 'main', '--', 'notes.txt'),
    value => value === 'notes.txt', 'latest files pushed')
  assert.equal(git(github.remotePath, 'show', 'main:notes.txt'), 'latest version')
  await syncState(host, id, 'pending')
  assert.equal(git(host.local, 'status', '--porcelain'), '')
  assert.deepEqual(Object.keys(JSON.parse(await readFile(syncPath, 'utf8')).pending), ['due'])
  vi.advanceTimersByTime(20000)
  await syncState(host, id, 'idle')
})

testEmptyRepo('sync reports Git access errors during branch lookup and push and can recover', async ({ host, github }) => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: initialTime })
  const { id } = await host.start()
  github.mode({ path: '/info/refs', status: 401 })
  vi.advanceTimersByTime(0)
  assert.equal((await syncState(host, id, 'error')).error, 'invalidPat')
  github.mode({ path: '/git-receive-pack', status: 403 })
  await host.post('sync', { action: 'retry', bindingId: id })
  vi.advanceTimersByTime(20000)
  assert.equal((await syncState(host, id, 'error')).error, 'repoAccessDenied')
  github.mode('normal')
  await host.post('sync', { action: 'retry', bindingId: id })
  vi.advanceTimersByTime(20000)
  await syncState(host, id, 'idle')
  assert.equal(git(github.remotePath, 'rev-list', '--count', 'main'), '1')
})

test('pull only fast-forwards a clean checkout of the current binding', async ({ host, github, repository, root }) => {
  await syncState(host, repository.id, 'idle')
  const check = () => host.post('sync', { action: 'checkPull' })
  const pull = () => host.post('sync', { action: 'pull' })
  const unchanged = { ok: true, updated: false }
  assert.deepEqual(await check(), { ok: true, needsPull: false })
  const other = join(root, 'other')
  git(root, 'clone', '-b', 'main', github.remotePath, other)
  async function updateRemote(content) {
    await writeFile(join(other, 'remote.txt'), content)
    git(other, 'add', 'remote.txt')
    git(other, 'commit', '-m', content)
    git(other, 'push', 'origin', 'main')
  }
  await updateRemote('new')
  assert.deepEqual(await check(), { ok: true, needsPull: true })
  assert.notEqual(git(host.local, 'rev-parse', 'HEAD'), git(other, 'rev-parse', 'HEAD'))
  // 远端检查结束后启动归档，即使工作区仍然干净也不能拉取。
  const queueDir = join(host.repositories, '.state', repository.id)
  await mkdir(queueDir, { recursive: true })
  const setBatch = state => writeFile(join(queueDir, 'parse.json'), JSON.stringify({
    version: 1,
    files: [{ originalName: 'a.pdf', savedName: 'a.pdf', sequence: 1, state: 'parsing' }],
    batches: [{ id: 'batch', bindingId: repository.id, state, files: ['a.pdf'],
      patient: { key: 'alice', name: 'Alice' }, sessionId: 'session', requestId: 'request' }],
  }))
  for (const state of ['starting', 'running']) {
    await setBatch(state)
    assert.deepEqual(await pull(), unchanged)
    assert.deepEqual(await check(), { ok: true, needsPull: false })
  }
  await setBatch('completed')
  assert.deepEqual(await check(), { ok: true, needsPull: true })
  const draft = join(host.local, 'draft.txt')
  await writeFile(draft, 'local')
  assert.deepEqual(await check(), { ok: true, needsPull: false })
  assert.deepEqual(await pull(), unchanged)
  await rm(draft)
  assert.deepEqual(await pull(), { ok: true, updated: true })
  assert.equal(await readFile(join(host.local, 'remote.txt'), 'utf8'), 'new')
  assert.equal(git(host.local, 'status', '--porcelain'), '')
  assert.deepEqual(await pull(), unchanged)
  assert.deepEqual(await check(), { ok: true, needsPull: false })
  git(host.local, 'commit', '--allow-empty', '-m', 'local')
  const local = git(host.local, 'rev-parse', 'HEAD')
  assert.deepEqual(await check(), { ok: true, needsPull: false })
  await updateRemote('diverged')
  assert.deepEqual(await check(), { ok: true, needsPull: true })
  const conflict = await pull()
  assert.equal(conflict.error, 'syncConflict')
  assert.match(conflict.stack, /at /)
  assert.equal(git(host.local, 'rev-parse', 'HEAD'), local)
})
