import assert from 'node:assert/strict'
import fsPromises, { access, mkdir, readFile } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { dirname, join } from 'node:path'
import { vi } from 'vitest'
import { reqAuthStatus, reqDownloadRepo, reqUploadMedicalFiles } from '../src_client/api.ts'
import { auth, repo } from './helpers/host.mjs'
import { git } from './helpers/git.mjs'
import { test, testEmptyRepo, testTrunkRepo } from './fixtures.mjs'

test('JSON and multipart requests log only returned Host stacks', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const failed = { ok: false, error: 'storageUnavailable', stack: 'Error: storage unavailable' }
  const upload = { ok: false, error: 'medicalUploadFailed', stack: 'Error: upload failed' }
  vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json(failed))
    .mockResolvedValueOnce(Response.json(upload))
    .mockResolvedValueOnce(Response.json({ ok: false, error: 'invalidPat' }))
  assert.deepEqual(await reqAuthStatus(), failed)
  assert.deepEqual(await reqUploadMedicalFiles([]), upload)
  await reqAuthStatus()
  assert.deepEqual(log.mock.calls, [[failed.stack], [upload.stack]])
})

test('authorization and fixed binding survive failed reads and restart', async ({ host, github, repository }) => {
  host.failRead(true)
  assert.equal((await host.post(auth, { action: 'status' })).error, 'storageUnavailable')
  host.failRead(false)
  github.unavailableOnce()
  assert.equal((await host.post(auth, { action: 'status' })).error, 'githubUnavailable')
  assert.equal((await host.post(auth, { action: 'status' })).login, 'tester')
  const { repository: current } = await host.post(repo, { action: 'status' })
  assert.equal(current.id, repository.id)
  assert.equal(current.branch, 'main')
  assert.equal((await host.post(repo, { action: 'download', fullName: 'tester/other' })).error, 'repoInvalid')
  assert.equal((await host.post(repo, { action: 'download', fullName: 'other/health' })).error, 'repoInvalid')
  host.restart()
  await host.post(auth, { action: 'status' })
  assert.equal((await host.post(repo, { action: 'status' })).repository.id, current.id)
})

testEmptyRepo('repository identity survives failed validation and reauthorization', async ({ host, github, repository }) => {
  const { id } = repository
  git(host.local, 'remote', 'set-url', 'origin', 'https://github.com/tester/other.git')
  const status = await host.post(repo, { action: 'status' })
  assert.equal(status.repository, null)
  assert.equal(status.needsDisconnect, true)
  assert.equal('disconnectBindingId' in status, false)

  git(host.local, 'remote', 'set-url', 'origin', 'https://github.com/tester/health.git')
  github.expireAuthorization()
  assert.deepEqual(await host.post(auth, { action: 'status' }), { ok: true, login: null, user: null, cleanup: null })
  assert.equal(host.credentials().binding.id, id)
  assert.equal((await host.post(auth, { action: 'authorize', pat: 'test_other_pat' })).user.login, 'other')
  assert.equal((await host.post(repo, { action: 'status' })).repository, null)
  assert.equal((await host.post(auth, { action: 'authorize', pat: 'test_renewed_pat' })).user.login, 'tester')
  assert.equal((await host.post(repo, { action: 'status' })).repository.id, id)
})

test('workspace removal checks ownership and preserves the repository', async ({ host, github, repository }) => {
  const { id } = repository
  const request = (action, fields = {}) => host.post('workspace', { action, ...fields })
  const report = join(host.local, 'users', 'alice', 'report.txt')
  const remoteHead = git(github.remotePath, 'rev-parse', 'HEAD')
  const { workspace } = await request('create')
  assert.deepEqual(workspace, { id: workspace.id, title: '健康管理', canDelete: true })

  // Existing installations saved ownership without the temporary title.
  delete host.credentials().workspace.pendingTitle
  assert.deepEqual((await request('status')).workspace, workspace)
  const target = { workspaceId: workspace.id }
  assert.equal((await request('delete', { ...target, bindingId: 'old-binding' })).error, 'bindingChanged')
  const registered = host.workspaces.get(workspace.id)
  registered.path = join(dirname(host.local), 'another')
  assert.equal((await request('delete', target)).error, 'workspaceChanged')
  registered.path = host.local

  host.failWorkspaceDelete(true)
  assert.equal((await request('delete', target)).error, 'workspaceDeleteFailed')
  assert.equal((await request('status')).workspace.canDelete, true)
  host.failWorkspaceDelete(false)
  host.failWorkspaceSettings(true)
  assert.equal((await request('delete', target)).error, 'workspaceDeleteFailed')
  assert.equal((await request('status')).workspace, null)
  assert.equal(host.credentials().workspace.id, workspace.id)

  const replacement = await host.registry.create(host.local, 'User replacement')
  host.failWorkspaceSettings(false)
  const replacementView = { id: replacement.id, title: replacement.title, canDelete: false }
  assert.deepEqual((await request('delete', target)).workspace, replacementView)
  assert.equal(host.credentials().workspace, null)
  assert.equal((await request('delete', target)).error, 'workspaceChanged')
  assert.equal((await request('delete', { workspaceId: replacement.id })).error, 'workspaceChanged')
  assert.equal(host.workspaces.get(replacement.id).title, 'User replacement')
  assert.equal((await host.post(repo, { action: 'status' })).repository.id, id)
  assert.equal(host.credentials().pat, 'test_pat')
  assert.equal(await readFile(report, 'utf8'), 'synthetic test report')
  assert.equal(git(github.remotePath, 'rev-parse', 'HEAD'), remoteHead)
})

testEmptyRepo('workspace registration reuses a concurrent user entry and recovers interrupted creation', async ({ host, repository }) => {
  const { id } = repository
  const request = action => host.post('workspace', { action, bindingId: id })

  let userWorkspace
  host.beforeWorkspaceCreate(async () => { userWorkspace = await host.registry.create(host.local, 'Concurrent user workspace') })
  const first = await request('create')
  assert.deepEqual(first.workspace, { id: userWorkspace.id, title: 'Concurrent user workspace', canDelete: false })
  assert.deepEqual(await request('create'), first)
  assert.equal(host.credentials().workspace, null)
  await host.registry.delete(userWorkspace.id)

  host.failWorkspaceSettings(true)
  assert.equal((await request('create')).error, 'workspaceCreateFailed')
  assert.equal(host.workspaces.size, 0)
  host.failWorkspaceSettings(false)
  host.failWorkspaceRename(true)
  assert.equal((await request('create')).error, 'workspaceCreateFailed')
  const ownedId = host.credentials().workspace.id
  host.failWorkspaceRename(false)

  const [status, create] = await Promise.all([request('status'), request('create')])
  assert.deepEqual(status.workspace, { id: ownedId, title: '健康管理', canDelete: true })
  assert.deepEqual(create, status)
  assert.deepEqual(await host.post('workspace', { action: 'delete', bindingId: id, workspaceId: ownedId }), {
    ok: true, workspace: null,
  })
  assert.equal((await host.post(repo, { action: 'status' })).repository.id, id)
})

test('download attempts to remove every old subdirectory and tolerates deletion failure', async ({ host }) => {
  const undeletable = join(host.repositories, 'old-checkout')
  const priorState = join(host.repositories, '.state', 'prior-binding')
  await mkdir(priorState, { recursive: true })
  await mkdir(undeletable)
  const remove = fsPromises.rm
  const deletion = vi.spyOn(fsPromises, 'rm').mockImplementation(async (path, options) => {
    if (path === undeletable) {
      throw Object.assign(new Error('Mock directory deletion failure'), { code: 'EACCES' })
    }
    return remove(path, options)
  })
  syncBuiltinESMExports()
  try {
    const repository = await host.start()
    assert.match(repository.localProjectPath, /[/\\]health_\d{10}$/)
    assert.ok(deletion.mock.calls.some(call => call[0] === undeletable))
    await access(undeletable)
    await assert.rejects(access(priorState), { code: 'ENOENT' })
  } finally {
    deletion.mockRestore()
    syncBuiltinESMExports()
  }
})

test('download streams clone progress to the client before publishing the checkout', async ({ host, github }) => {
  await host.post(auth, { action: 'authorize', pat: 'test_pat' })
  const progress = []
  const result = await reqDownloadRepo('tester/health', event => {
    progress.push(event)
    if (progress.length === 1) assert.equal(github.refRequests(), 0)
  })
  assert.equal(progress[0].message, 'Connecting to GitHub...')
  assert.ok(progress.some(event => event.message.startsWith('Receiving objects 100%') && event.percent === 100))
  assert.equal(result.ok, true)
  assert.equal(result.action, 'download')
})

testTrunkRepo('streamed download preserves clone errors', async ({ host }) => {
  await host.post(auth, { action: 'authorize', pat: 'test_pat' })
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  const result = await reqDownloadRepo('tester/health', () => {})
  assert.match(result.stack, /cloneRepository/)
  assert.ok(log.mock.calls.some(([message]) => message === result.stack))
  assert.equal(result.error, 'repoDownloadFailed')
})

test('download clones main directly even when the API advertises trunk', async ({ host, github, repository }) => {
  assert.equal(repository.branch, 'main')
  assert.equal(git(host.local, 'symbolic-ref', 'HEAD'), 'refs/heads/main')
  assert.equal(github.refRequests(), 1)
})

testTrunkRepo('a populated remote without main cannot be bound as an empty repository', async ({ host, github }) => {
  await host.post(auth, { action: 'authorize', pat: 'test_pat' })
  const result = await host.post(repo, { action: 'download', fullName: 'tester/health' })
  assert.equal(result.error, 'repoDownloadFailed')
  assert.equal(github.pushCount(), 0)
})

test('Git authenticates after the initial 401 challenge', async ({ host, github }) => {
  github.mode('challenge')
  await host.start()
  assert.equal(github.refRequests(), 2)
})

test('clone distinguishes rejected credentials, inaccessible repositories and rate limits', async ({ host, github }) => {
  await host.post(auth, { action: 'authorize', pat: 'test_pat' })
  for (const [status, error] of [[401, 'invalidPat'], [403, 'repoAccessDenied'], [404, 'repoAccessDenied'], [429, 'githubRateLimited']]) {
    github.mode({ path: status === 403 ? '/git-upload-pack' : '/info/refs', status })
    const result = await host.post(repo, { action: 'download', fullName: 'tester/health' })
    assert.equal(result.error, error, String(status))
  }
})

test('download reports a Git timeout without retrying', async ({ host, github }) => {
  await host.post(auth, { action: 'authorize', pat: 'test_pat' })
  github.mode('timeoutRefs')
  const result = await host.post(repo, { action: 'download', fullName: 'tester/health' })
  assert.equal(result.error, 'repoDownloadFailed')
  assert.equal(github.refRequests(), 1)
  assert.equal(github.pushCount(), 0)
})
