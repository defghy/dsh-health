import assert from 'node:assert/strict'
import { access, mkdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { vi } from 'vitest'
import { auth, repo } from './helpers/host.mjs'
import { git } from './helpers/git.mjs'
import { test, testEmptyRepo, syncState, initialTime } from './fixtures.mjs'

test('patient operations, workspace ownership, cleanup and remote history', async ({ host, github }) => {
  github.mode('failFirstClone')
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: initialTime })
  await host.post(auth, { action: 'authorize', pat: 'test_pat' })
  assert.equal((await host.post(repo, { action: 'download', fullName: 'tester/health' })).error, 'repoDownloadFailed')
  const { id, branch } = await host.start()
  assert.equal(branch, 'main')
  await assert.rejects(access(join(host.local, '.gitignore')), { code: 'ENOENT' })
  assert.equal((await host.post('workspace', { action: 'status', bindingId: id })).workspace, null)
  host.failWorkspaceCreate(true)
  assert.equal((await host.post('workspace', { action: 'create', bindingId: id })).error, 'workspaceCreateFailed')
  host.failWorkspaceCreate(false)
  const { workspace } = await host.post('workspace', { action: 'create', bindingId: id })
  assert.equal((await host.post('workspace', { action: 'create', bindingId: id })).workspace.id, workspace.id)

  const file = join(host.local, 'user.json')
  const original = await readFile(file, 'utf8')
  for (const invalid of ['not JSON', '[{"key":"a","name":" "}]', '[{"key":"a","name":"A"},{"key":"a","name":"B"}]']) {
    await writeFile(file, invalid)
    assert.equal((await host.post('patients', { action: 'list' })).error, 'patientFileInvalid')
    assert.equal(await readFile(file, 'utf8'), invalid)
  }
  await rm(file)
  assert.deepEqual(await host.post('patients', { action: 'list' }), { ok: true, bindingId: id, patients: [], current: null })
  await assert.rejects(access(file), { code: 'ENOENT' })
  await writeFile(file, original)

  assert.equal((await host.post('patients', { action: 'add', key: 'blank', name: ' ', operationId: 'blank' })).error, 'patientNameInvalid')
  assert.equal((await host.post('patients', { action: 'add', key: 'alice', name: 'Duplicate', operationId: 'duplicate' })).error, 'patientKeyExists')
  assert.equal((await host.post('patients', { action: 'delete', key: '../outside', operationId: 'escape' })).error, 'patientKeyInvalid')

  assert.equal((await host.post('patients', { action: 'select', key: 'alice' })).current.name, 'Alice')
  host.restart()
  await host.post(auth, { action: 'status' })
  assert.equal((await host.post('patients', { action: 'current' })).current.name, 'Alice')
  assert.equal(github.pushCount(), 0)

  const users = join(host.local, 'users')
  await rename(users, join(host.local, 'moved-users'))
  await symlink(join(host.local, 'moved-users'), users, 'dir')
  assert.equal((await host.post('patients', { action: 'delete', key: 'alice', operationId: 'linked' })).error, 'patientPathInvalid')
  await rm(users)
  await rename(join(host.local, 'moved-users'), users)

  const requests = [
    { action: 'add', key: 'bob', name: ' Bob ', operationId: 'one' },
    { action: 'rename', key: 'alice', name: 'Renamed', operationId: 'two' },
    { action: 'delete', key: 'alice', operationId: 'three' },
  ]
  // Each completed request consumes the latest local file.
  assert.equal((await host.post('patients', requests[0])).ok, true)
  const responses = await Promise.all(requests.slice(1).map(request => host.post('patients', request)))
  assert.ok(responses.every(response => response.ok))
  const deleted = await host.post('patients', requests[2])
  assert.equal(deleted.current, null)
  assert.deepEqual(deleted.patients, [{ key: 'bob', name: 'Bob' }])
  await assert.rejects(access(join(users, 'alice')), { code: 'ENOENT' })

  await writeFile(join(host.local, 'unrelated.txt'), 'include in the next sync')
  git(host.local, 'add', 'unrelated.txt')
  vi.advanceTimersByTime(20000)
  await syncState(host, id, 'idle')
  assert.equal(git(github.remotePath, 'rev-list', '--count', 'main'), '2')
  assert.match(git(github.remotePath, 'diff-tree', '--name-status', '--no-commit-id', '-r', 'main'), /M\s+user.json/)
  assert.match(git(github.remotePath, 'diff-tree', '--name-status', '--no-commit-id', '-r', 'main'), /D\s+users\/alice\/report.txt/)
  assert.equal(git(host.local, 'status', '--porcelain'), '')
  assert.equal(git(github.remotePath, 'show', 'main:unrelated.txt'), 'include in the next sync')

  await host.post('patients', { action: 'add', key: 'cara', name: 'Cara', operationId: 'queued' })
  host.failWorkspaceDelete(true)
  const disconnect = await host.post(repo, { action: 'disconnect' })
  assert.deepEqual(disconnect.cleanup, { state: 'workspaceFailed', path: host.local })
  assert.equal(host.credentials().pat, 'test_pat')
  assert.equal(host.credentials().selection, null)
  assert.equal((await host.post('patients', { action: 'list' })).error, 'bindingChanged')
  vi.advanceTimersByTime(20000)
  assert.equal(github.pushCount(), 1)
  host.failWorkspaceDelete(false)
  assert.equal((await host.post(repo, { action: 'retryCleanup' })).cleanup, null)
  assert.equal(host.workspaces.has(workspace.id), false)
  await assert.rejects(access(host.local), { code: 'ENOENT' })

  const rebound = await host.start()
  const refreshed = await host.post('patients', { action: 'list' })
  assert.equal(refreshed.bindingId, rebound.id)
  assert.equal(refreshed.current, null)
  const preexisting = await host.registry.create(rebound.localProjectPath, 'User-owned')
  assert.equal((await host.post('workspace', { action: 'create', bindingId: rebound.id })).workspace.id, preexisting.id)
  await rename(host.local, `${host.local}-saved`)
  await symlink(`${host.local}-saved`, host.local, 'dir')
  const unbound = await host.post(auth, { action: 'disconnect' })
  assert.deepEqual(unbound.cleanup, { state: 'directoryFailed', path: host.local })
  assert.equal(host.credentials().pat, null)
  assert.equal(host.workspaces.get(preexisting.id).title, 'User-owned')
  assert.equal(git(github.remotePath, 'rev-list', '--count', 'main'), '2')

  vi.advanceTimersByTime(60000)
  const next = await host.start()
  assert.notEqual(next.localProjectPath, rebound.localProjectPath)
  assert.equal((await host.post(repo, { action: 'status' })).cleanup, null)
})

testEmptyRepo('pending local writes and commit failures can be retried without reapplying an operation', async ({ host, github }) => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: initialTime })
  const { id, branch } = await host.start()
  assert.equal(branch, 'main')
  const syncPath = join(host.local, '.git', 'dsh-health', 'sync.json')
  await rename(syncPath, `${syncPath}.saved`)
  await mkdir(syncPath)
  const request = { action: 'add', key: 'alice', name: 'Alice', operationId: 'stable' }
  assert.equal((await host.post('patients', request)).error, 'patientWriteFailed')
  assert.equal(JSON.parse(await readFile(join(host.local, 'user.json'), 'utf8')).length, 1)
  await rm(syncPath, { recursive: true })
  await rename(`${syncPath}.saved`, syncPath)
  host.restart()
  await host.post(auth, { action: 'status' })
  assert.deepEqual((await host.post('patients', request)).patients, [{ key: 'alice', name: 'Alice' }])

  const referenceDirectory = join(host.local, '.git', 'refs', 'dsh-health')
  await writeFile(referenceDirectory, 'block creating the candidate ref')
  vi.advanceTimersByTime(20000)
  assert.equal((await syncState(host, id, 'failed')).status.error, 'syncCommitFailed')
  assert.equal(github.pushCount(), 0)
  assert.equal((await host.post('patients', { action: 'list' })).patients.length, 1)
  await rm(referenceDirectory)
  await host.post('sync', { action: 'retry', bindingId: id })
  vi.advanceTimersByTime(19999)
  assert.equal(github.pushCount(), 0)
  vi.advanceTimersByTime(1)
  await syncState(host, id, 'idle')
  assert.equal(github.pushCount(), 1)
  assert.equal(git(github.remotePath, 'rev-list', '--count', 'main'), '1')
})
