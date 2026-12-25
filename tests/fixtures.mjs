import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { inject, test as base, vi } from 'vitest'
import { git } from './helpers/git.mjs'
import { createGithub } from './helpers/github.mjs'
import { createHost, uploadReport } from './helpers/host.mjs'
import { mockMedicalDsh } from './helpers/dsh.mjs'

export const initialTime = Date.UTC(2026, 0, 1)

export const test = base.extend({
  template: 'seeded',
  medicalAgent: false,
  root: async ({}, use) => {
    const root = await mkdtemp(join(inject('gitServer').root, 'case-'))
    try {
      await use(root)
    } finally {
      await rm(root, { recursive: true, force: true, maxRetries: 5 })
    }
  },
  github: async ({ root, template }, use) => use(await createGithub(root, inject('gitServer'), template)),
  dsh: async ({ medicalAgent }, use) => use(medicalAgent ? mockMedicalDsh() : undefined),
  host: async ({ root, github, dsh }, use) => {
    // 用本地命令验证安装目录和参数，避免测试访问 npm。
    await writeFile(join(root, 'pnpm'), `#!/bin/sh
set -e
test "$1" = install
test -f package.json
mkdir -p node_modules
echo "$@" > node_modules/install-args
ln -sfn "$HEALTH_TEST_SHARP" node_modules/sharp
`, { mode: 0o755 })
    vi.stubEnv('HEALTH_TEST_SHARP', join(process.cwd(), 'node_modules/sharp'))
    vi.stubEnv('PATH', root + ':' + process.env.PATH)
    const host = createHost(join(root, 'profile'), dsh)
    host.remotePath = github.remotePath
    try {
      await use(host)
    } finally {
      host.stop()
    }
  },
  repository: async ({ host }, use) => use(await host.start()),
  patient: async ({ host, repository }, use) => {
    const result = await host.post('patients', { action: 'select', key: 'alice' })
    assert.equal(result.ok, true)
    await use({ repository, upload: (...args) => uploadReport(host, ...args) })
  },
})

export const testEmptyRepo = test.extend({ template: 'empty' })
export const testMissingRepo = test.extend({ template: 'missing' })
export const testTrunkRepo = test.extend({ template: 'trunk' })
export const testParsing = test.extend({ medicalAgent: true })

// 使用真实时间轮询 I/O，避免 vi.waitFor 自动推进同步重试的虚拟时钟。
export async function eventually(fn, matches, label) {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const value = await fn()
    if (matches(value)) return value
    await wait(10)
  }
  assert.fail(`${label}: ${JSON.stringify(await fn())}`)
}

export async function readSyncEvent(reader) {
  const { value } = await reader.read()
  const frame = new TextDecoder().decode(value)
  assert.match(frame, /^data: .*\n\n$/)
  const { event, data } = JSON.parse(frame.slice(6))
  assert.equal(event, '/push/github/syncStatus')
  return data
}

// 空闲快照可能早于后台任务，完成时还要确认工作区干净且两端一致。
export async function syncState(host, state, error) {
  await host.post('github/repo', { action: 'status' })
  return eventually(async () => {
    const response = await fetch('api/dsh-health/client/push')
    const reader = response.body.getReader()
    const status = await readSyncEvent(reader)
    await reader.cancel()
    if (state === 'idle' && status.status === 'idle') {
      if (git(host.local, 'status', '--porcelain') || git(host.local, 'rev-parse', 'HEAD') !== git(host.remotePath, 'rev-parse', 'main')) {
        return { status: 'pending' }
      }
    }
    return status
  }, value => value.status === state && (!error || value.error === error), state)
}
