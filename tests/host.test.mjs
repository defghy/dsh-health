import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { access, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import http from 'node:http'
import https from 'node:https'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { apply } from '../index.js'

const auth = 'github/auth'
const repo = 'github/repo'
const initialTime = Date.UTC(2026, 0, 1)
const gitIdentity = { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' }

function git(dir, ...args) {
  return execFileSync('git', ['-C', dir, ...args], { env: gitIdentity, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

async function fixture(t, { legacy = false, branch = 'main', empty = true, missing = false, failFirstClone = false } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'health-host-test-'))
  const stateHome = join(root, 'profile')
  const local = join(stateHome, 'health_repo', 'health')
  const remotePath = join(root, 'tester', 'health.git')
  await mkdir(dirname(remotePath), { recursive: true })
  let remoteExists = !missing
  let createCount = 0
  let authUnavailable = false
  let authExpired = false
  let mode = 'normal'
  let pushCount = 0
  let failClone = failFirstClone
  let pendingResponse
  let pushError
  let record
  let readFails = false
  let workspaceDeleteFails = false
  let workspaceCreateFails = false
  let workspaceRenameFails = false
  let workspaceSettingsFail = false
  let beforeWorkspaceCreate
  const conversations = new Map([['session-1', 'retained']])

  function createRemote() {
    git(root, 'init', '--bare', '-b', branch, remotePath)
    git(remotePath, 'config', 'http.receivepack', 'true')
    remoteExists = true
  }
  if (remoteExists) createRemote()

  if (!empty || legacy) {
    const seed = join(root, 'seed')
    await mkdir(seed)
    git(seed, 'init', '-b', branch)
    await mkdir(join(seed, 'users', 'alice'), { recursive: true })
    await writeFile(join(seed, 'users', 'alice', 'report.txt'), 'synthetic test report')
    await writeFile(join(seed, 'user.json'), '[{"key":"alice","name":"Alice"}]\n')
    git(seed, 'add', '.')
    git(seed, 'commit', '-m', 'Initial test data')
    git(seed, 'push', remotePath, branch)
  }
  if (legacy) {
    await mkdir(dirname(local), { recursive: true })
    git(root, 'clone', remotePath, local)
    git(local, 'remote', 'set-url', 'origin', 'https://github.com/tester/health.git')
    record = { kind: 'grant', payload: { pat: 'test_pat', localProjectPath: local, repositoryUrl: 'https://github.com/tester/health' } }
  }

  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost')
    const push = url.pathname.endsWith('/git-receive-pack')
    if (push) pushCount += 1
    if (push && mode === 'reject') {
      response.writeHead(503).end()
      request.resume()
      return
    }
    if (failClone && url.pathname.endsWith('/git-upload-pack')) {
      failClone = false
      response.writeHead(503).end()
      request.resume()
      return
    }
    const process = spawn('git', ['http-backend'], {
      env: {
        ...gitIdentity, GIT_PROJECT_ROOT: root, GIT_HTTP_EXPORT_ALL: '1', PATH_INFO: url.pathname,
        QUERY_STRING: url.search.slice(1), REQUEST_METHOD: request.method,
        CONTENT_TYPE: request.headers['content-type'] ?? '', CONTENT_LENGTH: request.headers['content-length'] ?? '',
        REMOTE_USER: 'tester', HTTP_GIT_PROTOCOL: request.headers['git-protocol'] ?? '',
      },
    })
    const chunks = []
    request.pipe(process.stdin)
    process.stdin.on('error', () => {})
    process.stdout.on('data', chunk => chunks.push(chunk))
    process.stderr.on('data', chunk => { pushError = String(chunk) })
    process.on('close', code => {
      if (!code && push && mode === 'lost') {
        response.destroy()
        return
      }
      const reply = () => {
        const data = Buffer.concat(chunks)
        const separator = data.indexOf('\r\n\r\n')
        if (code || separator < 0) {
          response.writeHead(500).end(pushError)
          return
        }
        const headers = Object.fromEntries(data.subarray(0, separator).toString().split('\r\n').map(line => {
          const index = line.indexOf(':')
          return [line.slice(0, index).toLowerCase(), line.slice(index + 1).trim()]
        }))
        const status = headers.status ? Number(headers.status.slice(0, 3)) : 200
        delete headers.status
        response.writeHead(status, headers).end(data.subarray(separator + 4))
      }
      if (push && mode === 'hold') pendingResponse = reply
      else reply()
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = stateHome
  const originalRequest = https.request
  t.mock.method(https, 'request', (options, callback) => options.hostname === 'github.com'
    ? http.request({ ...options, protocol: 'http:', hostname: '127.0.0.1', port: server.address().port }, callback)
    : originalRequest(options, callback))
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input)
    assert.equal(url.hostname, 'api.github.com')
    if (url.pathname === '/user') {
      if (authUnavailable) return new Response(null, { status: 503 })
      const authorization = options.headers.Authorization
      if (authorization === 'Bearer test_other_pat') return Response.json({ login: 'other', id: 2 })
      if (authorization === 'Bearer test_renewed_pat' || (!authExpired && authorization === 'Bearer test_pat')) {
        return Response.json({ login: 'tester', id: 1 })
      }
      return new Response(null, { status: 401 })
    }
    if (url.pathname === '/user/repos' && options.method === 'POST') {
      assert.deepEqual(JSON.parse(options.body), { name: 'health', private: true })
      createCount += 1
      createRemote()
    } else if (url.pathname.startsWith('/repos/tester/health/compare/')) {
      const [candidate, tip] = url.pathname.split('/').at(-1).split('...')
      try {
        git(remotePath, 'merge-base', '--is-ancestor', candidate, tip)
        return Response.json({ status: 'ahead' })
      } catch {
        return new Response(null, { status: 404 })
      }
    } else {
      assert.equal(url.pathname, '/repos/tester/health')
    }
    return remoteExists ? Response.json({ full_name: 'tester/health', default_branch: branch }) : new Response(null, { status: 404 })
  })

  const routes = new Map()
  const workspaces = new Map()
  let workspaceNumber = 0
  const settings = {
    async readRecord() {
      if (readFails) throw new Error('Test read failed')
      return record
    },
    async modifyRecord(key, mutate) {
      const next = await mutate(record)
      if (workspaceSettingsFail && next.payload.workspace !== record?.payload.workspace) throw new Error('Test workspace settings failed')
      record = next
      return record
    },
  }
  const registry = {
    get: id => workspaces.get(id),
    async resolveByPath(path) { return [...workspaces.values()].find(workspace => workspace.path === path) },
    async create(path, title) {
      if (workspaceCreateFails) throw new Error('Test workspace creation failed')
      const intervene = beforeWorkspaceCreate
      beforeWorkspaceCreate = undefined
      await intervene?.()
      const existing = await registry.resolveByPath(path)
      if (existing) return existing
      const workspace = {
        id: String(++workspaceNumber), path, title,
        async setTitle(value) {
          if (workspaceRenameFails) throw new Error('Test workspace rename failed')
          this.title = value
        },
      }
      workspaces.set(workspace.id, workspace)
      return workspace
    },
    async delete(id) {
      if (workspaceDeleteFails) throw new Error('Test workspace deletion failed')
      return workspaces.delete(id)
    },
  }
  const disposers = []
  const context = {
    connection: { fetch: { register(route) {
      routes.set(route.path, route.fetch)
      return () => routes.delete(route.path)
    } } },
    effect(install) { const dispose = install(); if (dispose) disposers.push(dispose) },
    credentials: settings,
    workspaceRegistry: registry,
  }
  function stop() {
    for (const dispose of disposers.splice(0).reverse()) dispose()
  }
  apply(context)
  t.after(async () => {
    stop()
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
    await rm(root, { recursive: true, force: true })
  })

  async function post(path, { action, ...body }) {
    const query = new URLSearchParams({ action })
    const request = new Request(`http://dsh.test/api/dsh-health/${path}?${query}`, {
      method: 'POST',
      body: JSON.stringify(body),
    })
    return (await routes.get(new URL(request.url).pathname)(request)).json()
  }
  async function start(action = 'download') {
    const authorization = await post(auth, { action: 'authorize', pat: 'test_pat' })
    assert.equal(authorization.login, 'tester')
    const bound = await post(repo, { action, fullName: 'tester/health' })
    assert.equal(bound.ok, true, JSON.stringify(bound))
    return bound.repository
  }
  return {
    local, remotePath, workspaces, conversations, registry, post, start,
    createCount: () => createCount, pushCount: () => pushCount, pendingResponse: () => pendingResponse,
    mode: value => { mode = value }, authUnavailable: value => { authUnavailable = value },
    failRead: value => { readFails = value }, failWorkspaceDelete: value => { workspaceDeleteFails = value },
    failWorkspaceCreate: value => { workspaceCreateFails = value },
    failWorkspaceRename: value => { workspaceRenameFails = value },
    failWorkspaceSettings: value => { workspaceSettingsFail = value },
    beforeWorkspaceCreate: callback => { beforeWorkspaceCreate = callback },
    expireAuthorization: () => { authExpired = true },
    restart: () => { stop(); apply(context) },
    credentials: () => record?.payload,
  }
}

async function eventually(fn, matches, label) {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const value = await fn()
    if (matches(value)) return value
    await wait(10)
  }
  assert.fail(`${label}: ${JSON.stringify(await fn())}`)
}

function patient(f, bindingId, payload) {
  return f.post('patients', { ...payload, bindingId })
}

async function syncState(f, bindingId, state) {
  return eventually(
    () => f.post('sync', { action: 'status', bindingId }),
    value => value.status?.state === state,
    state,
  )
}

test('authorization and fixed binding distinguish missing, legacy and failed reads', async t => {
  const f = await fixture(t, { legacy: true, branch: 'trunk' })
  f.failRead(true)
  assert.equal((await f.post(auth, { action: 'status' })).error, 'storageUnavailable')
  f.failRead(false)
  f.authUnavailable(true)
  assert.equal((await f.post(auth, { action: 'status' })).error, 'githubUnavailable')
  f.authUnavailable(false)
  assert.equal((await f.post(auth, { action: 'status' })).login, 'tester')
  const { repository } = await f.post(repo, { action: 'status' })
  assert.equal(repository.branch, 'trunk')
  assert.equal((await f.post(repo, { action: 'download', fullName: 'tester/other' })).error, 'repoInvalid')
  assert.equal((await f.post(repo, { action: 'download', fullName: 'other/health' })).error, 'repoInvalid')
  f.restart()
  await f.post(auth, { action: 'status' })
  assert.equal((await f.post(repo, { action: 'status' })).repository.id, repository.id)
})

test('repository identity survives failed validation and reauthorization', async t => {
  const f = await fixture(t)
  const { id } = await f.start()
  git(f.local, 'remote', 'set-url', 'origin', 'https://github.com/tester/other.git')
  const status = await f.post(repo, { action: 'status' })
  assert.equal(status.repository, null)
  assert.equal(status.needsDisconnect, true)
  assert.equal(status.disconnectBindingId, id)
  assert.equal((await f.post(repo, { action: 'disconnect', bindingId: null })).error, 'bindingChanged')

  git(f.local, 'remote', 'set-url', 'origin', 'https://github.com/tester/health.git')
  f.expireAuthorization()
  assert.deepEqual(await f.post(auth, { action: 'status' }), { ok: true, login: null, user: null, cleanup: null })
  assert.equal(f.credentials().binding.id, id)
  assert.equal((await f.post(auth, { action: 'authorize', pat: 'test_other_pat' })).user.login, 'other')
  assert.equal((await f.post(repo, { action: 'status' })).repository, null)
  assert.equal((await f.post(auth, { action: 'authorize', pat: 'test_renewed_pat' })).user.login, 'tester')
  assert.equal((await f.post(repo, { action: 'status' })).repository.id, id)
})

test('workspace removal checks ownership and preserves the repository and conversation history', async t => {
  const f = await fixture(t, { empty: false })
  const { id } = await f.start()
  const request = (action, fields = {}) => f.post('workspace', { action, ...fields })
  const report = join(f.local, 'users', 'alice', 'report.txt')
  const remoteHead = git(f.remotePath, 'rev-parse', 'HEAD')
  const { workspace } = await request('create')
  assert.deepEqual(workspace, { id: workspace.id, title: '健康管理', canDelete: true })

  // Existing installations saved ownership without the temporary title.
  delete f.credentials().workspace.pendingTitle
  assert.deepEqual((await request('status')).workspace, workspace)
  const target = { workspaceId: workspace.id }
  assert.equal((await request('delete', { ...target, bindingId: 'old-binding' })).error, 'bindingChanged')
  const registered = f.workspaces.get(workspace.id)
  registered.path = join(dirname(f.local), 'another')
  assert.equal((await request('delete', target)).error, 'workspaceChanged')
  registered.path = f.local

  f.failWorkspaceDelete(true)
  assert.equal((await request('delete', target)).error, 'workspaceDeleteFailed')
  assert.equal((await request('status')).workspace.canDelete, true)
  f.failWorkspaceDelete(false)
  f.failWorkspaceSettings(true)
  assert.equal((await request('delete', target)).error, 'workspaceDeleteFailed')
  assert.equal((await request('status')).workspace, null)
  assert.equal(f.credentials().workspace.id, workspace.id)

  const replacement = await f.registry.create(f.local, 'User replacement')
  f.failWorkspaceSettings(false)
  const replacementView = { id: replacement.id, title: replacement.title, canDelete: false }
  assert.deepEqual((await request('delete', target)).workspace, replacementView)
  assert.equal(f.credentials().workspace, null)
  assert.equal((await request('delete', target)).error, 'workspaceChanged')
  assert.equal((await request('delete', { workspaceId: replacement.id })).error, 'workspaceChanged')
  assert.equal(f.workspaces.get(replacement.id).title, 'User replacement')
  assert.equal((await f.post(repo, { action: 'status' })).repository.id, id)
  assert.equal(f.credentials().pat, 'test_pat')
  assert.equal(await readFile(report, 'utf8'), 'synthetic test report')
  assert.equal(git(f.remotePath, 'rev-parse', 'HEAD'), remoteHead)
  assert.equal(f.conversations.get('session-1'), 'retained')
})

test('workspace registration reuses a concurrent user entry and recovers interrupted creation', async t => {
  const f = await fixture(t)
  const { id } = await f.start()
  const request = action => f.post('workspace', { action, bindingId: id })

  let userWorkspace
  f.beforeWorkspaceCreate(async () => { userWorkspace = await f.registry.create(f.local, 'Concurrent user workspace') })
  const first = await request('create')
  assert.deepEqual(first.workspace, { id: userWorkspace.id, title: 'Concurrent user workspace', canDelete: false })
  assert.deepEqual(await request('create'), first)
  assert.equal(f.credentials().workspace, null)
  await f.registry.delete(userWorkspace.id)

  f.failWorkspaceSettings(true)
  assert.equal((await request('create')).error, 'workspaceCreateFailed')
  assert.equal(f.workspaces.size, 0)
  f.failWorkspaceSettings(false)
  f.failWorkspaceRename(true)
  assert.equal((await request('create')).error, 'workspaceCreateFailed')
  const ownedId = f.credentials().workspace.id
  f.failWorkspaceRename(false)

  const [status, create] = await Promise.all([request('status'), request('create')])
  assert.deepEqual(status.workspace, { id: ownedId, title: '健康管理', canDelete: true })
  assert.deepEqual(create, status)
  assert.deepEqual(await f.post('workspace', { action: 'delete', bindingId: id, workspaceId: ownedId }), {
    ok: true, workspace: null,
  })
  assert.equal((await f.post(repo, { action: 'status' })).repository.id, id)
})

test('private initialization, clock window, next batch, no-op and persisted retries', async t => {
  const f = await fixture(t, { missing: true })
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: initialTime })
  const clock = t.mock.timers
  assert.equal((await f.post(auth, { action: 'status' })).login, null)
  assert.equal((await f.post(auth, { action: 'authorize', pat: 'bad_pat' })).error, 'invalidPat')
  assert.equal((await f.post(auth, { action: 'authorize', pat: 'test_pat' })).login, 'tester')
  assert.equal((await f.post(repo, { action: 'status' })).repository, null)
  assert.equal((await f.post(repo, { action: 'find' })).available, false)

  // Block the first local initialization after GitHub has accepted creation.
  await mkdir(dirname(f.local), { recursive: true })
  await writeFile(f.local, 'temporary obstruction')
  assert.equal((await f.post(repo, { action: 'create' })).ok, false)
  await rm(f.local)
  const { id } = await f.start('create')
  assert.equal(f.createCount(), 1)
  assert.equal(f.pushCount(), 0)
  assert.deepEqual(await patient(f, id, { action: 'list' }), { ok: true, bindingId: id, patients: [], current: null })
  const add = (key, operationId = key) => patient(f, id, { action: 'add', key, name: key, operationId })
  assert.equal((await add('alice')).ok, true)
  clock.tick(5000)
  assert.equal((await add('bob')).ok, true)
  clock.tick(14000)
  assert.equal((await add('cara')).ok, true)
  assert.equal(f.pushCount(), 0)
  f.mode('hold')
  clock.tick(1000)
  await eventually(f.pendingResponse, Boolean, 'first push reached remote')
  assert.equal(f.pushCount(), 1)
  assert.equal(git(f.remotePath, 'rev-list', '--count', 'main'), '1')
  assert.match(git(f.remotePath, 'show', 'main:user.json'), /cara/)
  assert.equal((await add('dina')).ok, true)
  assert.doesNotMatch(git(f.remotePath, 'show', 'main:user.json'), /dina/)
  clock.tick(19000)
  f.mode('normal')
  f.pendingResponse()()
  await syncState(f, id, 'pending')
  assert.equal(f.pushCount(), 1)
  clock.tick(1000)
  await syncState(f, id, 'idle')
  assert.equal(f.pushCount(), 2)
  assert.match(git(f.remotePath, 'show', 'main:user.json'), /dina/)
  assert.equal(git(f.local, 'status', '--porcelain'), '')

  assert.equal((await add('dina')).patients.length, 4)
  await patient(f, id, { action: 'rename', key: 'dina', name: 'temporary', operationId: 'rename-a' })
  await patient(f, id, { action: 'rename', key: 'dina', name: 'dina', operationId: 'rename-b' })
  clock.tick(20000)
  await syncState(f, id, 'idle')
  assert.equal(f.pushCount(), 2)

  f.mode('reject')
  await add('erin')
  clock.tick(20000)
  assert.equal((await syncState(f, id, 'failed')).status.error, 'syncPushFailed')
  f.restart()
  await f.post(auth, { action: 'status' })
  assert.equal((await syncState(f, id, 'failed')).status.error, 'syncPushFailed')
  assert.equal((await patient(f, id, { action: 'list' })).patients.length, 5)
  assert.equal((await f.post('sync', { action: 'status' })).status.state, 'failed')
  assert.equal((await f.post('sync', { action: 'retry' })).status.state, 'pending')
  f.mode('lost')
  clock.tick(19999)
  assert.equal(f.pushCount(), 3)
  clock.tick(1)
  assert.equal((await syncState(f, id, 'failed')).status.error, 'syncPushFailed')
  assert.equal(git(f.remotePath, 'rev-list', '--count', 'main'), '3')
  assert.equal(f.pushCount(), 4)
  await f.post('sync', { action: 'retry', bindingId: id })
  f.mode('normal')
  clock.tick(20000)
  await syncState(f, id, 'idle')
  assert.equal(f.pushCount(), 4)
  assert.equal(git(f.local, 'status', '--porcelain'), '')

  await add('faye')
  f.restart()
  await f.post(auth, { action: 'status' })
  assert.equal((await syncState(f, id, 'pending')).status.state, 'pending')
  clock.tick(20000)
  await syncState(f, id, 'idle')
  assert.match(git(f.remotePath, 'show', 'main:user.json'), /faye/)

  await add('gail')
  const parent = git(f.remotePath, 'rev-parse', 'main')
  const remoteUpdate = git(f.remotePath, 'commit-tree', 'main^{tree}', '-p', parent, '-m', 'Independent remote commit')
  git(f.remotePath, 'update-ref', 'refs/heads/main', remoteUpdate)
  clock.tick(20000)
  assert.equal((await syncState(f, id, 'failed')).status.error, 'syncConflict')
  assert.equal(git(f.remotePath, 'rev-parse', 'main'), remoteUpdate)
  assert.equal((await patient(f, id, { action: 'list' })).patients.at(-1).key, 'gail')
})

test('patient operations, workspace ownership, cleanup and remote history', async t => {
  const f = await fixture(t, { branch: 'trunk', empty: false, failFirstClone: true })
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: initialTime })
  const clock = t.mock.timers
  await f.post(auth, { action: 'authorize', pat: 'test_pat' })
  assert.equal((await f.post(repo, { action: 'download', fullName: 'tester/health' })).error, 'repoDownloadFailed')
  const { id, branch } = await f.start()
  assert.equal(branch, 'trunk')
  assert.equal((await f.post('workspace', { action: 'status', bindingId: id })).workspace, null)
  f.failWorkspaceCreate(true)
  assert.equal((await f.post('workspace', { action: 'create', bindingId: id })).error, 'workspaceCreateFailed')
  f.failWorkspaceCreate(false)
  const { workspace } = await f.post('workspace', { action: 'create', bindingId: id })
  assert.equal((await f.post('workspace', { action: 'create', bindingId: id })).workspace.id, workspace.id)

  const file = join(f.local, 'user.json')
  const original = await readFile(file, 'utf8')
  for (const invalid of ['not JSON', '[{"key":"a","name":" "}]', '[{"key":"a","name":"A"},{"key":"a","name":"B"}]']) {
    await writeFile(file, invalid)
    assert.equal((await patient(f, id, { action: 'list' })).error, 'patientFileInvalid')
    assert.equal(await readFile(file, 'utf8'), invalid)
  }
  await rm(file)
  assert.deepEqual(await f.post('patients', { action: 'list' }), { ok: true, bindingId: id, patients: [], current: null })
  assert.equal((await patient(f, 'old-binding', { action: 'list' })).error, 'bindingChanged')
  await assert.rejects(access(file), { code: 'ENOENT' })
  await writeFile(file, original)

  assert.equal((await patient(f, id, { action: 'add', key: 'blank', name: ' ', operationId: 'blank' })).error, 'patientNameInvalid')
  assert.equal((await patient(f, id, { action: 'add', key: 'alice', name: 'Duplicate', operationId: 'duplicate' })).error, 'patientKeyExists')
  assert.equal((await patient(f, id, { action: 'delete', key: '../outside', operationId: 'escape' })).error, 'patientKeyInvalid')

  assert.equal((await f.post('patients', { action: 'select', key: 'alice' })).current.name, 'Alice')
  f.restart()
  await f.post(auth, { action: 'status' })
  assert.equal((await f.post('patients', { action: 'current' })).current.name, 'Alice')
  assert.equal(f.pushCount(), 0)

  const users = join(f.local, 'users')
  await rename(users, join(f.local, 'moved-users'))
  await symlink(join(f.local, 'moved-users'), users, 'dir')
  assert.equal((await patient(f, id, { action: 'delete', key: 'alice', operationId: 'linked' })).error, 'patientPathInvalid')
  await rm(users)
  await rename(join(f.local, 'moved-users'), users)

  const requests = [
    { action: 'add', key: 'bob', name: ' Bob ', operationId: 'one' },
    { action: 'rename', key: 'alice', name: 'Renamed', operationId: 'two' },
    { action: 'delete', key: 'alice', operationId: 'three' },
  ]
  // Each completed request consumes the latest local file.
  assert.equal((await f.post('patients', requests[0])).ok, true)
  const responses = await Promise.all(requests.slice(1).map(request => f.post('patients', request)))
  assert.ok(responses.every(response => response.ok))
  const deleted = await patient(f, id, requests[2])
  assert.equal(deleted.current, null)
  assert.deepEqual(deleted.patients, [{ key: 'bob', name: 'Bob' }])
  await assert.rejects(access(join(users, 'alice')), { code: 'ENOENT' })

  await writeFile(join(f.local, 'unrelated.txt'), 'keep staged locally')
  git(f.local, 'add', 'unrelated.txt')
  clock.tick(20000)
  await syncState(f, id, 'idle')
  assert.equal(git(f.remotePath, 'rev-list', '--count', 'trunk'), '2')
  assert.match(git(f.remotePath, 'diff-tree', '--name-status', '--no-commit-id', '-r', 'trunk'), /M\s+user.json/)
  assert.match(git(f.remotePath, 'diff-tree', '--name-status', '--no-commit-id', '-r', 'trunk'), /D\s+users\/alice\/report.txt/)
  assert.equal(git(f.local, 'diff', '--cached', '--name-only'), 'unrelated.txt')

  await patient(f, id, { action: 'add', key: 'cara', name: 'Cara', operationId: 'queued' })
  f.failWorkspaceDelete(true)
  const disconnect = await f.post(repo, { action: 'disconnect' })
  assert.deepEqual(disconnect.cleanup, { state: 'workspaceFailed', path: f.local })
  assert.equal(f.credentials().pat, 'test_pat')
  assert.equal(f.credentials().selection, null)
  assert.equal((await patient(f, id, { action: 'list' })).error, 'bindingChanged')
  clock.tick(20000)
  assert.equal(f.pushCount(), 1)
  f.failWorkspaceDelete(false)
  assert.equal((await f.post(repo, { action: 'retryCleanup' })).cleanup, null)
  assert.equal(f.workspaces.has(workspace.id), false)
  assert.equal(f.conversations.get('session-1'), 'retained')
  await assert.rejects(access(f.local), { code: 'ENOENT' })

  const rebound = await f.start()
  const refreshed = await patient(f, rebound.id, { action: 'list' })
  assert.equal(refreshed.bindingId, rebound.id)
  assert.equal(refreshed.current, null)
  const staleDisconnect = await f.post(repo, { action: 'disconnect', bindingId: id })
  assert.equal(staleDisconnect.error, 'bindingChanged')
  const preexisting = await f.registry.create(rebound.localProjectPath, 'User-owned')
  assert.equal((await f.post('workspace', { action: 'create', bindingId: rebound.id })).workspace.id, preexisting.id)
  await rename(f.local, `${f.local}-saved`)
  await symlink(`${f.local}-saved`, f.local, 'dir')
  const unbound = await f.post(auth, { action: 'disconnect' })
  assert.deepEqual(unbound.cleanup, { state: 'directoryFailed', path: f.local })
  assert.equal(f.credentials().pat, null)
  assert.equal(f.workspaces.get(preexisting.id).title, 'User-owned')
  assert.equal(git(f.remotePath, 'rev-list', '--count', 'trunk'), '2')
})

test('pending local writes and commit failures can be retried without reapplying an operation', async t => {
  const f = await fixture(t, { branch: 'trunk' })
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: initialTime })
  const clock = t.mock.timers
  const { id, branch } = await f.start()
  assert.equal(branch, 'trunk')
  const syncPath = join(f.local, '.git', 'dsh-health', 'sync.json')
  await rename(syncPath, `${syncPath}.saved`)
  await mkdir(syncPath)
  const request = { action: 'add', key: 'alice', name: 'Alice', operationId: 'stable' }
  assert.equal((await patient(f, id, request)).error, 'patientWriteFailed')
  assert.equal(JSON.parse(await readFile(join(f.local, 'user.json'), 'utf8')).length, 1)
  await rm(syncPath, { recursive: true })
  await rename(`${syncPath}.saved`, syncPath)
  f.restart()
  await f.post(auth, { action: 'status' })
  assert.deepEqual((await patient(f, id, request)).patients, [{ key: 'alice', name: 'Alice' }])

  const referenceDirectory = join(f.local, '.git', 'refs', 'dsh-health')
  await writeFile(referenceDirectory, 'block creating the candidate ref')
  clock.tick(20000)
  assert.equal((await syncState(f, id, 'failed')).status.error, 'syncCommitFailed')
  assert.equal(f.pushCount(), 0)
  assert.equal((await patient(f, id, { action: 'list' })).patients.length, 1)
  await rm(referenceDirectory)
  await f.post('sync', { action: 'retry', bindingId: id })
  clock.tick(19999)
  assert.equal(f.pushCount(), 0)
  clock.tick(1)
  await syncState(f, id, 'idle')
  assert.equal(f.pushCount(), 1)
  assert.equal(git(f.remotePath, 'rev-list', '--count', 'trunk'), '1')
})
