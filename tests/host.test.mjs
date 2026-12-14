import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import fsPromises, { access, link, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import http from 'node:http'
import https from 'node:https'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { apply } from '../index.js'
import { reqDownloadRepo } from '../src_client/api.ts'

const auth = 'github/auth'
const repo = 'github/repo'
const initialTime = Date.UTC(2026, 0, 1)
const gitIdentity = { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' }

function git(dir, ...args) {
  return execFileSync('git', ['-C', dir, ...args], { env: gitIdentity, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

async function fixture(t, { branch = 'main', empty = true, withGitignore = false, missing = false, failFirstClone = false, dsh } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'health-host-test-'))
  const stateHome = join(root, 'profile')
  const repositories = join(stateHome, 'health_repo')
  let local = join(repositories, 'health')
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

  if (!empty) {
    const seed = join(root, 'seed')
    await mkdir(seed)
    git(seed, 'init', '-b', branch)
    await mkdir(join(seed, 'users', 'alice'), { recursive: true })
    await writeFile(join(seed, 'users', 'alice', 'report.txt'), 'synthetic test report')
    await writeFile(join(seed, 'user.json'), '[{"key":"alice","name":"Alice"}]\n')
    if (withGitignore) {
      await fsPromises.copyFile(new URL('../src_host/templates/repo/gitignore.template', import.meta.url), join(seed, '.gitignore'))
    }
    git(seed, 'add', '.')
    git(seed, 'commit', '-m', 'Initial test data')
    git(seed, 'push', remotePath, branch)
  }
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost')
    if (mode === 'challenge' && !request.headers.authorization) {
      response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Git"' }).end()
      request.resume()
      return
    }
    if (mode.path && url.pathname.endsWith(mode.path)) {
      response.writeHead(mode.status).end()
      request.resume()
      return
    }
    if (mode === 'rejectRefs' && url.pathname.endsWith('/info/refs')) {
      response.writeHead(503).end()
      request.resume()
      return
    }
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
  let refRequests = 0
  t.mock.method(https, 'request', (options, callback) => {
    if (options.hostname !== 'github.com') return originalRequest(options, callback)
    if (options.path.includes('/info/refs')) refRequests++
    if (options.path.includes('/info/refs') && mode === 'timeoutRefs') {
      assert.equal(options.timeout, 5_000)
      const request = new EventEmitter()
      request.abort = () => {}
      request.end = () => queueMicrotask(() => request.emit('timeout'))
      return request
    }
    return http.request({ ...options, protocol: 'http:', hostname: '127.0.0.1', port: server.address().port }, callback)
  })
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(input, 'http://dsh.test/')
    if (url.hostname === 'dsh.test') return routes.get(url.pathname)(new Request(url, options))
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
    return remoteExists ? Response.json({ full_name: 'tester/health', default_branch: 'trunk' }) : new Response(null, { status: 404 })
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
      local = next.payload.binding?.localProjectPath ?? next.payload.initializing?.localProjectPath ?? local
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
    ...dsh?.services,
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
    await rm(root, { recursive: true, force: true, maxRetries: 5 })
  })

  async function post(path, { action, ...body }, form) {
    if (path === repo && action === 'download') return reqDownloadRepo(body.fullName, () => {})
    const query = new URLSearchParams({ action })
    const request = new Request(`http://dsh.test/api/dsh-health/${path}?${query}`, {
      method: 'POST',
      body: form ?? JSON.stringify(body),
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
    get local() { return local }, repositories, remotePath, workspaces, conversations, registry, post, start,
    createCount: () => createCount, pushCount: () => pushCount, pendingResponse: () => pendingResponse,
    async removeRemote() {
      await rm(remotePath, { recursive: true })
      remoteExists = false
    },
    refRequests: () => refRequests,
    mode: value => { mode = value }, authUnavailable: value => { authUnavailable = value },
    failRead: value => { readFails = value }, failWorkspaceDelete: value => { workspaceDeleteFails = value },
    failWorkspaceCreate: value => { workspaceCreateFails = value },
    failWorkspaceRename: value => { workspaceRenameFails = value },
    failWorkspaceSettings: value => { workspaceSettingsFail = value },
    beforeWorkspaceCreate: callback => { beforeWorkspaceCreate = callback },
    expireAuthorization: () => { authExpired = true },
    stop, restart: () => { stop(); apply(context) },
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

async function syncState(f, bindingId, state) {
  return eventually(
    () => f.post('sync', { action: 'status', bindingId }),
    value => value.status?.state === state,
    state,
  )
}

test('authorization and fixed binding survive failed reads and restart', async t => {
  const f = await fixture(t, { empty: false })
  await f.start()
  f.failRead(true)
  assert.equal((await f.post(auth, { action: 'status' })).error, 'storageUnavailable')
  f.failRead(false)
  f.authUnavailable(true)
  assert.equal((await f.post(auth, { action: 'status' })).error, 'githubUnavailable')
  f.authUnavailable(false)
  assert.equal((await f.post(auth, { action: 'status' })).login, 'tester')
  const { repository } = await f.post(repo, { action: 'status' })
  assert.equal(repository.branch, 'main')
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
  assert.equal('disconnectBindingId' in status, false)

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

test('private initialization, leading and trailing sync, no-op and persisted retries', async t => {
  const f = await fixture(t, { missing: true })
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: new Date(2026, 11, 1, 11, 5).getTime() })
  const clock = t.mock.timers
  assert.equal((await f.post(auth, { action: 'status' })).login, null)
  assert.equal((await f.post(auth, { action: 'authorize', pat: 'bad_pat' })).error, 'invalidPat')
  assert.equal((await f.post(auth, { action: 'authorize', pat: 'test_pat' })).login, 'tester')
  assert.equal((await f.post(repo, { action: 'status' })).repository, null)
  assert.equal((await f.post(repo, { action: 'find' })).available, false)

  // Block the first local initialization after GitHub has accepted creation.
  const checkout = join(f.repositories, 'health_2612011105')
  const legacy = join(f.repositories, 'health')
  await mkdir(legacy, { recursive: true })
  await writeFile(checkout, 'temporary obstruction')
  assert.equal((await f.post(repo, { action: 'create' })).ok, false)
  await assert.rejects(access(legacy), { code: 'ENOENT' })
  await rm(checkout)

  // GitHub now advertises the empty repository for download.
  f.restart()
  const repository = await f.start('download')
  const { id } = repository
  assert.equal(repository.localProjectPath, checkout)
  assert.equal(f.createCount(), 1)
  assert.equal(f.pushCount(), 0)
  for (const [file, source] of [['.gitignore', 'gitignore.template'], ['rawfiles.json', 'rawfiles.json'], ['user.json', 'user.json']]) {
    const template = new URL(`../src_host/templates/repo/${source}`, import.meta.url)
    assert.deepEqual(await readFile(join(f.local, file)), await readFile(template))
  }
  await assert.rejects(access(join(f.local, 'gitignore.template')), { code: 'ENOENT' })
  assert.equal(git(f.local, 'check-ignore', 'raw/report.pdf'), 'raw/report.pdf')
  assert.throws(() => git(f.local, 'check-ignore', 'users/alice/raw/report.pdf'), { status: 1 })
  assert.deepEqual(await f.post('patients', { action: 'list' }), { ok: true, bindingId: id, patients: [], current: null })
  f.mode('hold')
  clock.tick(0)
  await eventually(f.pendingResponse, Boolean, 'first push reached remote')
  assert.equal(f.pushCount(), 1)
  assert.equal(git(f.remotePath, 'rev-list', '--count', 'main'), '1')
  assert.equal(git(f.remotePath, 'show', 'main:.gitignore'),
    (await readFile(new URL('../src_host/templates/repo/gitignore.template', import.meta.url), 'utf8')).trim())
  assert.equal(git(f.remotePath, 'show', 'main:rawfiles.json'), '{}')
  assert.deepEqual(JSON.parse(git(f.remotePath, 'show', 'main:user.json')), [])

  const add = (key, operationId = key) => f.post('patients', { action: 'add', key, name: key, operationId })
  clock.tick(5000)
  assert.equal((await add('alice')).ok, true)
  clock.tick(5000)
  assert.equal((await add('bob')).ok, true)
  clock.tick(9000)
  assert.equal((await add('cara')).ok, true)
  assert.equal((await add('dina')).ok, true)
  assert.doesNotMatch(git(f.remotePath, 'show', 'main:user.json'), /dina/)
  f.mode('normal')
  f.pendingResponse()()
  await syncState(f, id, 'pending')
  assert.equal(f.pushCount(), 1)
  clock.tick(1000)
  await syncState(f, id, 'idle')
  assert.equal(f.pushCount(), 2)
  assert.deepEqual(JSON.parse(git(f.remotePath, 'show', 'main:user.json')).map(item => item.key), ['alice', 'bob', 'cara', 'dina'])
  assert.equal(git(f.local, 'status', '--porcelain'), '')

  assert.equal((await add('dina')).patients.length, 4)
  await f.post('patients', { action: 'rename', key: 'dina', name: 'temporary', operationId: 'rename-a' })
  await f.post('patients', { action: 'rename', key: 'dina', name: 'dina', operationId: 'rename-b' })
  clock.tick(20000)
  await syncState(f, id, 'idle')
  assert.equal(f.pushCount(), 2)

  clock.tick(20000)
  f.mode('reject')
  await add('erin')
  clock.tick(0)
  assert.equal((await syncState(f, id, 'failed')).status.error, 'syncPushFailed')
  f.restart()
  await f.post(auth, { action: 'status' })
  assert.equal((await syncState(f, id, 'failed')).status.error, 'syncPushFailed')
  assert.equal((await f.post('patients', { action: 'list' })).patients.length, 5)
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
  assert.equal((await f.post('patients', { action: 'list' })).patients.at(-1).key, 'gail')
})

test('create rechecks a pending repository that disappeared from GitHub', async t => {
  const f = await fixture(t, { missing: true })
  t.mock.timers.enable({ apis: ['Date'], now: new Date(2026, 11, 1, 11, 5).getTime() })
  await f.post(auth, { action: 'authorize', pat: 'test_pat' })
  const checkout = join(f.repositories, 'health_2612011105')
  await mkdir(f.repositories, { recursive: true })
  await writeFile(checkout, 'temporary obstruction')
  assert.equal((await f.post(repo, { action: 'create' })).error, 'repoLocalError')
  assert.equal(f.createCount(), 1)
  assert.equal(f.credentials().initializing.fullName, 'tester/health')
  await rm(checkout)
  await f.removeRemote()

  assert.equal((await f.post(repo, { action: 'download', fullName: 'tester/health' })).error, 'repoAccessDenied')
  f.mode('rejectRefs')
  const repository = await f.start('create')
  assert.equal(f.createCount(), 2)
  assert.equal(repository.localProjectPath, checkout)
  assert.equal(repository.branch, 'main')
  assert.equal(git(checkout, 'symbolic-ref', 'HEAD'), 'refs/heads/main')
  await access(join(checkout, '.agents/skills/health-parse-files/SKILL.md'))
})

test('download attempts to remove every old subdirectory and tolerates deletion failure', async t => {
  const f = await fixture(t, { empty: false })
  const undeletable = join(f.repositories, 'old-checkout')
  const priorState = join(f.repositories, '.state', 'prior-binding')
  await mkdir(priorState, { recursive: true })
  await mkdir(undeletable)
  const remove = fsPromises.rm
  const deletion = t.mock.method(fsPromises, 'rm', async (path, options) => {
    if (path === undeletable) {
      throw Object.assign(new Error('Mock directory deletion failure'), { code: 'EACCES' })
    }
    return remove(path, options)
  })
  syncBuiltinESMExports()
  try {
    const repository = await f.start()
    assert.match(repository.localProjectPath, /[/\\]health_\d{10}$/)
    assert.ok(deletion.mock.calls.some(call => call.arguments[0] === undeletable))
    await access(undeletable)
    await assert.rejects(access(priorState), { code: 'ENOENT' })
  } finally {
    deletion.mock.restore()
    syncBuiltinESMExports()
  }
})

test('Host startup installs current skill templates and syncs the latest working tree', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: initialTime })
  const clock = t.mock.timers
  const f = await fixture(t)
  const { id } = await f.start()
  clock.tick(20000)
  await syncState(f, id, 'idle')

  const skill = '.agents/skills/health-parse-files/'
  const instructions = `${skill}SKILL.md`
  const script = `${skill}scripts/update_health.mjs`
  const schema = `${skill}references/health.ts`
  const currentInstructions = await readFile(join(f.local, instructions), 'utf8')
  const currentScript = await readFile(join(f.local, script), 'utf8')
  const currentSchema = await readFile(join(f.local, schema), 'utf8')

  await writeFile(join(f.local, instructions), 'Older instructions\n')
  await writeFile(join(f.local, script), '// Older script\n')
  git(f.local, 'add', instructions, script)
  git(f.local, 'rm', schema)
  git(f.local, 'commit', '-m', 'Older skill templates')
  git(f.local, 'push', f.remotePath, 'main')
  // A prior startup may have installed a file before recording it for sync.
  await writeFile(join(f.local, script), currentScript)
  await writeFile(join(f.local, 'unrelated.txt'), 'staged version')
  git(f.local, 'add', 'unrelated.txt')

  f.restart()
  await syncState(f, id, 'pending')
  assert.equal(await readFile(join(f.local, instructions), 'utf8'), currentInstructions)
  assert.equal(await readFile(join(f.local, schema), 'utf8'), currentSchema)
  f.restart()
  await syncState(f, id, 'pending')
  await writeFile(join(f.local, 'unrelated.txt'), 'latest version at sync time')
  clock.tick(20000)
  await syncState(f, id, 'idle')
  assert.equal(git(f.remotePath, 'show', `main:${instructions}`), currentInstructions.trim())
  assert.equal(git(f.remotePath, 'show', `main:${script}`), currentScript.trim())
  assert.equal(git(f.remotePath, 'show', `main:${schema}`), currentSchema.trim())
  assert.equal(git(f.local, 'status', '--porcelain'), '')
  assert.equal(git(f.remotePath, 'show', 'main:unrelated.txt'), 'latest version at sync time')
  assert.equal(f.pushCount(), 2)

  f.restart()
  await syncState(f, id, 'idle')
  clock.tick(20000)
  assert.equal(f.pushCount(), 2)
})

test('sync finishes an older prepared commit and stages the latest files for the next batch', async t => {
  const f = await fixture(t, { empty: false })
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: initialTime })
  const clock = t.mock.timers
  const { id } = await f.start()
  clock.tick(20000)
  await syncState(f, id, 'idle')

  const base = git(f.local, 'rev-parse', 'main')
  const file = join(f.local, 'notes.txt')
  await writeFile(file, 'previously prepared version')
  git(f.local, 'add', 'notes.txt')
  const tree = git(f.local, 'write-tree')
  const oid = git(f.local, 'commit-tree', tree, '-p', base, '-m', 'Previously prepared sync')
  git(f.local, 'update-ref', 'refs/dsh-health/sync', oid)
  git(f.local, 'read-tree', base)
  const edits = { 'notes.txt': { oid: git(f.local, 'rev-parse', `${oid}:notes.txt`), type: 'blob', mode: '100644' } }
  await writeFile(file, 'latest version')
  f.stop()
  const syncPath = join(f.local, '.git', 'dsh-health', 'sync.json')
  await writeFile(syncPath, JSON.stringify({
    bindingId: id, lastStart: Date.now(),
    active: { due: Date.now(), edits, candidate: { base, oid } },
    pending: { due: Date.now() + 20000, edits },
  }))
  f.restart()
  await syncState(f, id, 'pending')
  clock.tick(20000)
  await eventually(() => git(f.remotePath, 'rev-parse', 'main'), tip => tip === oid, 'older commit pushed')
  await syncState(f, id, 'pending')
  assert.equal(git(f.local, 'diff', '--cached', '--name-only'), '')
  assert.deepEqual(Object.keys(JSON.parse(await readFile(syncPath, 'utf8')).pending), ['due'])
  clock.tick(20000)
  await syncState(f, id, 'idle')
  assert.equal(git(f.remotePath, 'show', 'main:notes.txt'), 'latest version')
})

test('download streams clone progress to the client before publishing the checkout', async t => {
  const f = await fixture(t, { empty: false })
  await f.post(auth, { action: 'authorize', pat: 'test_pat' })
  const progress = []
  const result = await reqDownloadRepo('tester/health', event => {
    progress.push(event)
    if (progress.length === 1) assert.equal(f.refRequests(), 0)
  })
  assert.equal(progress[0].message, 'Connecting to GitHub...')
  assert.ok(progress.some(event => event.message.startsWith('Receiving objects 100%') && event.percent === 100))
  assert.equal(result.ok, true)
  assert.equal(result.action, 'download')
})

test('streamed download preserves clone errors', async t => {
  const f = await fixture(t, { branch: 'trunk', empty: false })
  await f.post(auth, { action: 'authorize', pat: 'test_pat' })
  const result = await reqDownloadRepo('tester/health', () => {})
  assert.equal(result.error, 'repoDownloadFailed')
})

test('download clones main directly even when the API advertises trunk', async t => {
  const f = await fixture(t, { empty: false })
  const repository = await f.start()
  assert.equal(repository.branch, 'main')
  assert.equal(git(f.local, 'symbolic-ref', 'HEAD'), 'refs/heads/main')
  assert.equal(f.refRequests(), 1)
})

test('a populated remote without main cannot be bound as an empty repository', async t => {
  const f = await fixture(t, { branch: 'trunk', empty: false })
  await f.post(auth, { action: 'authorize', pat: 'test_pat' })
  const result = await f.post(repo, { action: 'download', fullName: 'tester/health' })
  assert.equal(result.error, 'repoDownloadFailed')
  assert.equal(f.pushCount(), 0)
})

test('Git authenticates after the initial 401 challenge', async t => {
  const f = await fixture(t, { empty: false })
  f.mode('challenge')
  await f.start()
  assert.equal(f.refRequests(), 2)
})

test('clone distinguishes rejected credentials, inaccessible repositories and rate limits', async t => {
  const f = await fixture(t, { empty: false })
  await f.post(auth, { action: 'authorize', pat: 'test_pat' })
  for (const [status, error] of [[401, 'invalidPat'], [403, 'repoAccessDenied'], [404, 'repoAccessDenied'], [429, 'githubRateLimited']]) {
    f.mode({ path: status === 403 ? '/git-upload-pack' : '/info/refs', status })
    const result = await f.post(repo, { action: 'download', fullName: 'tester/health' })
    assert.equal(result.error, error, String(status))
  }
})

test('sync reports Git access errors during branch lookup and push and can recover', async t => {
  const f = await fixture(t)
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: initialTime })
  const { id } = await f.start()
  f.mode({ path: '/info/refs', status: 401 })
  t.mock.timers.tick(0)
  assert.equal((await syncState(f, id, 'failed')).status.error, 'invalidPat')
  f.mode({ path: '/git-receive-pack', status: 403 })
  await f.post('sync', { action: 'retry', bindingId: id })
  t.mock.timers.tick(20000)
  assert.equal((await syncState(f, id, 'failed')).status.error, 'repoAccessDenied')
  f.mode('normal')
  await f.post('sync', { action: 'retry', bindingId: id })
  t.mock.timers.tick(20000)
  await syncState(f, id, 'idle')
  assert.equal(git(f.remotePath, 'rev-list', '--count', 'main'), '1')
})

test('download reports a Git timeout without retrying', async t => {
  const f = await fixture(t, { empty: false })
  await f.post(auth, { action: 'authorize', pat: 'test_pat' })
  f.mode('timeoutRefs')
  const result = await f.post(repo, { action: 'download', fullName: 'tester/health' })
  assert.equal(result.error, 'repoDownloadFailed')
  assert.equal(f.refRequests(), 1)
  assert.equal(f.pushCount(), 0)
})

test('patient operations, workspace ownership, cleanup and remote history', async t => {
  const f = await fixture(t, { empty: false, failFirstClone: true })
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: initialTime })
  const clock = t.mock.timers
  await f.post(auth, { action: 'authorize', pat: 'test_pat' })
  assert.equal((await f.post(repo, { action: 'download', fullName: 'tester/health' })).error, 'repoDownloadFailed')
  const { id, branch } = await f.start()
  assert.equal(branch, 'main')
  await assert.rejects(access(join(f.local, '.gitignore')), { code: 'ENOENT' })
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
    assert.equal((await f.post('patients', { action: 'list' })).error, 'patientFileInvalid')
    assert.equal(await readFile(file, 'utf8'), invalid)
  }
  await rm(file)
  assert.deepEqual(await f.post('patients', { action: 'list' }), { ok: true, bindingId: id, patients: [], current: null })
  await assert.rejects(access(file), { code: 'ENOENT' })
  await writeFile(file, original)

  assert.equal((await f.post('patients', { action: 'add', key: 'blank', name: ' ', operationId: 'blank' })).error, 'patientNameInvalid')
  assert.equal((await f.post('patients', { action: 'add', key: 'alice', name: 'Duplicate', operationId: 'duplicate' })).error, 'patientKeyExists')
  assert.equal((await f.post('patients', { action: 'delete', key: '../outside', operationId: 'escape' })).error, 'patientKeyInvalid')

  assert.equal((await f.post('patients', { action: 'select', key: 'alice' })).current.name, 'Alice')
  f.restart()
  await f.post(auth, { action: 'status' })
  assert.equal((await f.post('patients', { action: 'current' })).current.name, 'Alice')
  assert.equal(f.pushCount(), 0)

  const users = join(f.local, 'users')
  await rename(users, join(f.local, 'moved-users'))
  await symlink(join(f.local, 'moved-users'), users, 'dir')
  assert.equal((await f.post('patients', { action: 'delete', key: 'alice', operationId: 'linked' })).error, 'patientPathInvalid')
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
  const deleted = await f.post('patients', requests[2])
  assert.equal(deleted.current, null)
  assert.deepEqual(deleted.patients, [{ key: 'bob', name: 'Bob' }])
  await assert.rejects(access(join(users, 'alice')), { code: 'ENOENT' })

  await writeFile(join(f.local, 'unrelated.txt'), 'include in the next sync')
  git(f.local, 'add', 'unrelated.txt')
  clock.tick(20000)
  await syncState(f, id, 'idle')
  assert.equal(git(f.remotePath, 'rev-list', '--count', 'main'), '2')
  assert.match(git(f.remotePath, 'diff-tree', '--name-status', '--no-commit-id', '-r', 'main'), /M\s+user.json/)
  assert.match(git(f.remotePath, 'diff-tree', '--name-status', '--no-commit-id', '-r', 'main'), /D\s+users\/alice\/report.txt/)
  assert.equal(git(f.local, 'status', '--porcelain'), '')
  assert.equal(git(f.remotePath, 'show', 'main:unrelated.txt'), 'include in the next sync')

  await f.post('patients', { action: 'add', key: 'cara', name: 'Cara', operationId: 'queued' })
  f.failWorkspaceDelete(true)
  const disconnect = await f.post(repo, { action: 'disconnect' })
  assert.deepEqual(disconnect.cleanup, { state: 'workspaceFailed', path: f.local })
  assert.equal(f.credentials().pat, 'test_pat')
  assert.equal(f.credentials().selection, null)
  assert.equal((await f.post('patients', { action: 'list' })).error, 'bindingChanged')
  clock.tick(20000)
  assert.equal(f.pushCount(), 1)
  f.failWorkspaceDelete(false)
  assert.equal((await f.post(repo, { action: 'retryCleanup' })).cleanup, null)
  assert.equal(f.workspaces.has(workspace.id), false)
  assert.equal(f.conversations.get('session-1'), 'retained')
  await assert.rejects(access(f.local), { code: 'ENOENT' })

  const rebound = await f.start()
  const refreshed = await f.post('patients', { action: 'list' })
  assert.equal(refreshed.bindingId, rebound.id)
  assert.equal(refreshed.current, null)
  const preexisting = await f.registry.create(rebound.localProjectPath, 'User-owned')
  assert.equal((await f.post('workspace', { action: 'create', bindingId: rebound.id })).workspace.id, preexisting.id)
  await rename(f.local, `${f.local}-saved`)
  await symlink(`${f.local}-saved`, f.local, 'dir')
  const unbound = await f.post(auth, { action: 'disconnect' })
  assert.deepEqual(unbound.cleanup, { state: 'directoryFailed', path: f.local })
  assert.equal(f.credentials().pat, null)
  assert.equal(f.workspaces.get(preexisting.id).title, 'User-owned')
  assert.equal(git(f.remotePath, 'rev-list', '--count', 'main'), '2')

  clock.tick(60000)
  const next = await f.start()
  assert.notEqual(next.localProjectPath, rebound.localProjectPath)
  assert.equal((await f.post(repo, { action: 'status' })).cleanup, null)
})

test('pending local writes and commit failures can be retried without reapplying an operation', async t => {
  const f = await fixture(t)
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: initialTime })
  const clock = t.mock.timers
  const { id, branch } = await f.start()
  assert.equal(branch, 'main')
  const syncPath = join(f.local, '.git', 'dsh-health', 'sync.json')
  await rename(syncPath, `${syncPath}.saved`)
  await mkdir(syncPath)
  const request = { action: 'add', key: 'alice', name: 'Alice', operationId: 'stable' }
  assert.equal((await f.post('patients', request)).error, 'patientWriteFailed')
  assert.equal(JSON.parse(await readFile(join(f.local, 'user.json'), 'utf8')).length, 1)
  await rm(syncPath, { recursive: true })
  await rename(`${syncPath}.saved`, syncPath)
  f.restart()
  await f.post(auth, { action: 'status' })
  assert.deepEqual((await f.post('patients', request)).patients, [{ key: 'alice', name: 'Alice' }])

  const referenceDirectory = join(f.local, '.git', 'refs', 'dsh-health')
  await writeFile(referenceDirectory, 'block creating the candidate ref')
  clock.tick(20000)
  assert.equal((await syncState(f, id, 'failed')).status.error, 'syncCommitFailed')
  assert.equal(f.pushCount(), 0)
  assert.equal((await f.post('patients', { action: 'list' })).patients.length, 1)
  await rm(referenceDirectory)
  await f.post('sync', { action: 'retry', bindingId: id })
  clock.tick(19999)
  assert.equal(f.pushCount(), 0)
  clock.tick(1)
  await syncState(f, id, 'idle')
  assert.equal(f.pushCount(), 1)
  assert.equal(git(f.remotePath, 'rev-list', '--count', 'main'), '1')
})

const medical = 'medical'

function uploadReport(host, name, contents, type = 'application/pdf', extra = false) {
  const form = new FormData()
  form.set('file', new Blob([contents], { type }), name)
  if (extra) form.append('file', new Blob([contents], { type }), 'extra.pdf')
  return host.post(medical, { action: 'upload' }, form)
}

const queuePath = (host, id) => join(dirname(host.local), '.state', id, 'parse.json')
const readQueue = (host, id) => readFile(queuePath(host, id), 'utf8').then(JSON.parse)
const readRawFiles = host => readFile(join(host.local, 'rawfiles.json'), 'utf8').then(JSON.parse)

function runMedicalScript(root, raw, reports, reason) {
  const script = join(root, '.agents', 'skills', 'health-parse-files', 'scripts', 'update_health.mjs')
  const args = [script, '--raw', raw, '--reports', JSON.stringify(reports),
    '--curr-patient-key', 'alice', '--curr-patient-name', 'Alice']
  if (reason !== undefined) args.push('--reason', reason)
  execFileSync(process.execPath, args, { cwd: root, stdio: 'pipe' })
}
const medicalStatus = host => host.post(medical, { action: 'status' })

test('medical upload validates the binding, patient and single-file request before writing', async t => {
  const host = await fixture(t, { empty: false })
  assert.equal((await medicalStatus(host)).error, 'bindingChanged')
  assert.equal((await uploadReport(host, 'report.pdf', 'report')).error, 'bindingChanged')
  await host.start()
  assert.equal((await uploadReport(host, 'report.pdf', 'report')).error, 'medicalPatientRequired')
  await host.post('patients', { action: 'select', key: 'alice' })
  assert.equal((await uploadReport(host, 'report.pdf', 'report', 'application/pdf', true)).error, 'medicalFileInvalid')
  assert.equal((await uploadReport(host, 'report.txt', 'report', 'text/plain')).error, 'medicalFileInvalid')
  await assert.rejects(access(join(host.local, 'raw')), { code: 'ENOENT' })
  await assert.rejects(access(join(host.local, 'parse.json')), { code: 'ENOENT' })
})

test('medical upload atomically registers unique names and recovers an orphaned original', async t => {
  const host = await fixture(t, { empty: false, withGitignore: true })
  const { id } = await host.start()
  await host.post('patients', { action: 'select', key: 'alice' })
  const savedName = `报告_${createHash('md5').update('report').digest('hex')}.PDF`
  await mkdir(join(host.local, 'raw'))
  await writeFile(join(host.local, 'raw', savedName), 'different content')
  assert.equal((await uploadReport(host, '报告.PDF', 'report')).error, 'medicalFileConflict')
  assert.equal(await readFile(join(host.local, 'raw', savedName), 'utf8'), 'different content')
  await writeFile(join(host.local, 'raw', savedName), 'report')
  const results = await Promise.all(Array.from({ length: 3 }, () => uploadReport(host, '报告.PDF', 'report')))
  assert.equal(results.filter(result => result.ok && !result.duplicate).length, 1)
  assert.equal(results.filter(result => result.ok && result.duplicate).length, 2)
  const queue = await readQueue(host, id)
  assert.equal(queue.files.length, 1)
  assert.equal(queue.files[0].savedName, savedName)
  for (const state of ['queued', 'parsing', 'succeeded', 'failed']) {
    await writeFile(join(host.local, 'rawfiles.json'), JSON.stringify({ [savedName]: { state } }))
    const duplicate = state === 'succeeded' || state === 'queued'
    assert.deepEqual(await uploadReport(host, '报告.PDF', 'report'), {
      ok: true, duplicate, state: duplicate ? state : 'queued',
    })
  }
  assert.equal((await uploadReport(host, '报告.PDF', 'other')).duplicate, false)
  assert.equal((await uploadReport(host, 'other.PDF', 'report')).duplicate, false)
  assert.deepEqual((await medicalStatus(host)).counts, { queued: 3, parsing: 0, succeeded: 0, failed: 0 })
  assert.equal(git(host.local, 'ls-files', 'raw', 'parse.json'), '')
})

test('medical queue fills missing index entries and preserves existing repository states', async t => {
  const host = await fixture(t, { empty: false })
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: initialTime })
  const { id } = await host.start()
  const reportName = name => `${name}_${createHash('md5').update(name).digest('hex')}.pdf`
  const queue = { version: 1, files: [
    { originalName: 'old.pdf', savedName: reportName('old'), sequence: 1, state: 'failed' },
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
    [reportName('old')]: { state: 'failed' }, [reportName('overlap')]: { state: 'succeeded' },
    [reportName('remote')]: { state: 'parsing' },
  })
  await host.post('patients', { action: 'select', key: 'alice' })
  assert.deepEqual(await uploadReport(host, 'remote.pdf', 'remote'), { ok: true, duplicate: false, state: 'queued' })
  assert.equal(await readFile(join(host.local, 'raw', reportName('remote')), 'utf8'), 'remote')
  assert.equal((await host.post('sync', { action: 'status', bindingId: id })).status.state, 'pending')
  t.mock.timers.tick(0)
  await syncState(host, id, 'idle')
  assert.deepEqual(JSON.parse(git(host.remotePath, 'show', 'main:rawfiles.json')), await readRawFiles(host))
})


function mockMedicalDsh() {
  const dsh = { prompts: [], creates: [], cancellations: [], observeErrors: 0, sessions: new Map() }
  dsh.session = id => {
    if (!dsh.sessions.has(id)) {
      const record = { events: [] }
      record.agent = {
        status: 'idle',
        session: { id },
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
  dsh.end = (id, kind) => {
    const record = dsh.session(id)
    record.events.push({ type: 'turn/end', data: { turn: 1, reason: { kind } } })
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
        assert.equal(dsh.session(prompt.sessionId).preset, 'danger-full-access')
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
    agents: { get: id => dsh.sessions.get(id)?.agent },
    sessions: { async flush() { return true } },
  }
  return dsh
}

const getArguments = prompt => JSON.parse(prompt.content[0].text.substring('/health-parse-files '.length))
const batches = (host, count) => eventually(() => medicalStatus(host), value => value.batches?.length === count, 'batches')
const promptCount = (dsh, count) => eventually(() => dsh.prompts.length, value => value === count, 'prompts')
const batchState = (host, index, state) => eventually(() => medicalStatus(host),
  value => value.batches?.[index]?.state === state, state)

test('multiple selected documents enter the queue before parsing and report partial failures', async t => {
  const dsh = mockMedicalDsh()
  const host = await fixture(t, { empty: false, dsh })
  const { id } = await host.start()
  await host.post('patients', { action: 'select', key: 'alice' })
  assert.deepEqual((await medicalStatus(host)).counts, { queued: 0, parsing: 0, succeeded: 0, failed: 0 })
  const other = dsh.session('other')
  other.preset = 'workspace-write'
  const form = new FormData()
  form.append('file', new Blob(['first'], { type: 'application/pdf' }), 'first.pdf')
  form.append('file', new Blob(['first'], { type: 'application/pdf' }), 'first.pdf')
  form.append('file', new Blob(['invalid'], { type: 'text/plain' }), 'invalid.txt')
  form.append('file', new Blob(['second'], { type: 'image/png' }), 'second.png')
  assert.deepEqual(await host.post(medical, { action: 'upload-batch' }, form), { ok: true, uploaded: 2, duplicates: 1, failed: 1 })

  await promptCount(dsh, 1)
  assert.equal(other.preset, 'workspace-write')
  const { files } = await readQueue(host, id)
  assert.deepEqual(files.map(file => file.originalName), ['first.pdf', 'second.png'])
  assert.deepEqual(getArguments(dsh.prompts[0]).files, files.map(file => file.savedName))
  assert.deepEqual((await medicalStatus(host)).counts, { queued: 0, parsing: 2, succeeded: 0, failed: 0 })
})

test('medical queue uses FIFO batches of 50 and the patient selected at each start', async t => {
  const dsh = mockMedicalDsh()
  const host = await fixture(t, { empty: false, dsh })
  await host.start()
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

test('medical sessions recover before prompt, after acceptance, while running and after interruption', async t => {
  const dsh = mockMedicalDsh()
  const host = await fixture(t, { empty: false, dsh })
  const { id } = await host.start()
  await host.post('patients', { action: 'select', key: 'alice' })
  const create = Promise.withResolvers()
  dsh.beforeCreate = () => create.promise
  await uploadReport(host, 'first.pdf', 'one')
  await eventually(() => dsh.creates.length, count => count === 1, 'creation started')
  assert.equal((await uploadReport(host, 'first.pdf', 'one')).duplicate, true)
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
  await uploadReport(host, 'second.pdf', 'two')
  await promptCount(dsh, 2)
  const second = (await readQueue(host, id)).batches[1]
  assert.equal(second.state, 'starting')
  host.restart()
  admitted.resolve()
  dsh.end(second.sessionId, 'interrupted')
  assert.equal((await batchState(host, 1, 'interrupted')).counts.parsing, 1)
  assert.equal(dsh.prompts.length, 2)
})

test('reupload retries interrupted parsing but skips files in the active session', async t => {
  const dsh = mockMedicalDsh()
  const host = await fixture(t, { empty: false, dsh })
  const { id } = await host.start()
  await host.post('patients', { action: 'select', key: 'alice' })
  const upload = () => uploadReport(host, 'report.pdf', 'report')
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
  await uploadReport(host, 'next.pdf', 'next')
  runMedicalScript(host.local, name, [{ type: 'lab', name: 'Lab', items: [] }])
  dsh.end(dsh.prompts[1].sessionId, 'completed')
  await promptCount(dsh, 3)
  assert.deepEqual(getArguments(dsh.prompts[2]).files, [(await readQueue(host, id)).files[1].savedName])
})

test('medical settlement preserves script results and recovers from a session query failure', async t => {
  const dsh = mockMedicalDsh()
  const host = await fixture(t, { empty: false, dsh })
  await host.start()
  await host.post('patients', { action: 'select', key: 'alice' })
  await uploadReport(host, 'first.pdf', 'first')
  await promptCount(dsh, 1)
  await uploadReport(host, 'second.pdf', 'second')
  await uploadReport(host, 'third.pdf', 'third')
  dsh.end(dsh.prompts[0].sessionId, 'completed')
  await promptCount(dsh, 2)
  const raw = join(host.local, 'raw')
  const [success, failure] = getArguments(dsh.prompts[1]).files
  runMedicalScript(host.local, success, [{ type: 'lab', name: 'Lab', items: [] }])
  runMedicalScript(host.local, failure, [], '无文字')
  assert.deepEqual(await uploadReport(host, 'third.pdf', 'third'), { ok: true, duplicate: true, state: 'failed' })
  await rename(raw, `${raw}.saved`)
  await writeFile(raw, 'temporary path error')
  dsh.observeErrors = 1
  dsh.end(dsh.prompts[1].sessionId, 'error')
  const state = await batchState(host, 1, 'interrupted')
  assert.deepEqual(state.counts, { queued: 0, parsing: 1, succeeded: 1, failed: 1 })
  assert.deepEqual((await readRawFiles(host))[failure], { state: 'failed', reason: '无文字' })
  await rm(raw)
  await rename(`${raw}.saved`, raw)
  assert.equal((await uploadReport(host, 'second.pdf', 'second')).duplicate, true)
  assert.equal((await uploadReport(host, 'third.pdf', 'third')).state, 'queued')
  await promptCount(dsh, 3)
  assert.deepEqual(getArguments(dsh.prompts[2]).files, [failure])
  assert.deepEqual((await readRawFiles(host))[failure], { state: 'parsing' })
})

test('medical sync recovers the handoff, merges edits and excludes raw queue data', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: initialTime })
  const clock = t.mock.timers
  const dsh = mockMedicalDsh()
  const host = await fixture(t, { empty: false, withGitignore: true, dsh })
  const { id } = await host.start()
  clock.tick(20000)
  await syncState(host, id, 'idle')
  const baseline = git(host.remotePath, 'rev-list', '--count', 'main')
  await host.post('patients', { action: 'select', key: 'alice' })

  await uploadReport(host, 'empty.pdf', 'empty')
  await promptCount(dsh, 1)
  dsh.end(dsh.prompts[0].sessionId, 'completed')
  const syncPath = join(host.local, '.git', 'dsh-health', 'sync.json')
  const sync = () => readFile(syncPath, 'utf8').then(JSON.parse)
  await eventually(sync, result => !!result.medicalBatchId, 'empty batch receipt')
  assert.deepEqual(Object.keys((await sync()).pending), ['due'])

  await uploadReport(host, 'interrupted.pdf', 'interrupted')
  await promptCount(dsh, 2)
  await writeFile(join(host.local, 'users', 'alice', 'partial.json'), 'partial')
  dsh.end(dsh.prompts[1].sessionId, 'aborted')
  await batchState(host, 1, 'interrupted')
  assert.deepEqual(Object.keys((await sync()).pending), ['due'])

  await uploadReport(host, 'normal.pdf', 'normal')
  await promptCount(dsh, 3)
  const [archivedName] = getArguments(dsh.prompts[2]).files
  runMedicalScript(host.local, archivedName, [{ type: 'lab', name: 'Lab', items: [] }])
  await rm(join(host.local, 'users', 'alice', 'report.txt'))
  await writeFile(join(host.local, 'users', 'alice', 'partial.json'), 'complete')
  const backup = `${syncPath}.saved`
  await rename(syncPath, backup)
  await mkdir(syncPath)
  dsh.end(dsh.prompts[2].sessionId, 'completed')
  await eventually(() => readQueue(host, id), queue => queue.batches[2]?.syncPending === true, 'unacknowledged sync handoff')
  host.stop()
  await rm(syncPath, { recursive: true })
  await rename(backup, syncPath)
  host.restart()
  await host.post(auth, { action: 'status' })
  await syncState(host, id, 'pending')
  assert.deepEqual(Object.keys((await sync()).pending), ['due'])

  await uploadReport(host, 'more.pdf', 'more')
  await promptCount(dsh, 4)
  await writeFile(join(host.local, 'users', 'alice', 'more.json'), 'another report')
  dsh.end(dsh.prompts[3].sessionId, 'completed')
  await batchState(host, 3, 'completed')
  const { id: medicalBatchId } = (await readQueue(host, id)).batches[3]
  await eventually(sync, result => result.medicalBatchId === medicalBatchId, 'medical batch handed off to sync')
  host.mode('hold')
  clock.tick(20000)
  await eventually(host.pendingResponse, Boolean, 'network push held')
  await uploadReport(host, 'next.pdf', 'next')
  await promptCount(dsh, 5)
  assert.equal((await host.post('sync', { action: 'status', bindingId: id })).status.state, 'running')
  host.pendingResponse()()
  await syncState(host, id, 'pending')
  assert.equal(Number(git(host.remotePath, 'rev-list', '--count', 'main')), Number(baseline) + 1)
  assert.equal(git(host.remotePath, 'show', 'main:users/alice/partial.json'), 'complete')
  assert.equal(git(host.remotePath, 'show', 'main:users/alice/more.json'), 'another report')
  assert.equal(git(host.remotePath, 'show', `main:users/alice/raw/${archivedName}`), 'normal')
  assert.deepEqual(JSON.parse(git(host.remotePath, 'show', 'main:rawfiles.json'))[archivedName], { state: 'succeeded' })
  assert.equal(git(host.remotePath, 'ls-tree', '-r', '--name-only', 'main', '--', 'parse.json', 'raw', 'users/alice/report.txt'), '')
  host.mode('normal')
  clock.tick(20000)
  await syncState(host, id, 'idle')
  const [nextName] = getArguments(dsh.prompts[4]).files
  assert.deepEqual(JSON.parse(git(host.remotePath, 'show', 'main:rawfiles.json'))[nextName], { state: 'parsing' })
})

test('medical queue pauses for patient deletion and both forms of disconnect', async t => {
  const dsh = mockMedicalDsh()
  const host = await fixture(t, { empty: false, dsh })
  const { id } = await host.start()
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

test('medical archive resolves the report patient and recovers interrupted writes', async t => {
  const root = await mkdtemp(join(tmpdir(), 'health-skill-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const script = new URL('../src_host/templates/skills/health-parse-files/scripts/update_health.mjs', import.meta.url).pathname
  await mkdir(join(root, 'raw'))
  await writeFile(join(root, 'user.json'), JSON.stringify([{ key: 'alice', name: 'Alice' }, { key: 'bob', name: 'Bob' }]))
  function run(raw, reports, ...options) {
    return execFileSync(process.execPath, [script, '--raw', raw, '--reports', JSON.stringify(reports),
      '--curr-patient-key', 'alice', '--curr-patient-name', 'Alice', ...options], { cwd: root, stdio: 'pipe' })
  }
  const indexPath = join(root, 'rawfiles.json')
  const readIndex = () => readFile(indexPath, 'utf8').then(JSON.parse)
  await writeFile(join(root, 'raw', 'identified.pdf'), 'identified')
  run('identified.pdf', [
    { type: 'lab', name: 'Blood test', patientName: 'Bob', items: [] },
    { type: 'lab', name: 'Second test', patientName: 'Alice', items: [] },
  ])
  assert.equal(JSON.parse(await readFile(join(root, 'users', 'bob', 'lab.json'), 'utf8'))[0].patientKey, 'bob')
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
