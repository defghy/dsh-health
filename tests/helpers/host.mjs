import assert from 'node:assert/strict'
import { join } from 'node:path'
import { vi } from 'vitest'
import { apply } from '../../index.js'
import { reqDownloadRepo } from '../../src_client/api.ts'

export const auth = 'github/auth'
export const repo = 'github/repo'

// 只将客户端相对请求交给插件路由，GitHub 请求继续走 MSW。
export function createHost(stateHome, dsh) {
  vi.stubEnv('DSH_HOME', stateHome)
  const repositories = join(stateHome, 'health_repo')
  let local = join(repositories, 'health')
  let record
  let readFails = false
  let workspaceDeleteFails = false
  let workspaceCreateFails = false
  let workspaceRenameFails = false
  let workspaceSettingsFail = false
  let beforeWorkspaceCreate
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
    async archiveSession(id) { dsh.archived.push(id) },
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
  const fetch = globalThis.fetch
  vi.stubGlobal('fetch', (input, options) => {
    const url = new URL(input, 'http://dsh.test/')
    if (url.hostname === 'dsh.test') return routes.get(url.pathname)(new Request(url, options))
    return fetch(input, options)
  })
  apply(context)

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
    get local() { return local }, repositories, workspaces, registry, post, start,
    failRead: value => { readFails = value }, failWorkspaceDelete: value => { workspaceDeleteFails = value },
    failWorkspaceCreate: value => { workspaceCreateFails = value },
    failWorkspaceRename: value => { workspaceRenameFails = value },
    failWorkspaceSettings: value => { workspaceSettingsFail = value },
    beforeWorkspaceCreate: callback => { beforeWorkspaceCreate = callback },
    stop, restart: () => { stop(); apply(context) },
    credentials: () => record?.payload,
  }
}

export function uploadReport(host, name, contents, type = 'application/pdf', extra = false) {
  const form = new FormData()
  form.set('file', new Blob([contents], { type }), name)
  if (extra) form.append('file', new Blob([contents], { type }), 'extra.pdf')
  return host.post('medical', { action: 'upload' }, form)
}
