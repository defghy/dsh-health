import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { cp, rm } from 'node:fs/promises'
import { request } from 'node:http'
import https from 'node:https'
import { basename, join } from 'node:path'
import { http } from 'msw'
import { setupServer } from 'msw/node'
import { vi } from 'vitest'
import { git } from './git.mjs'

// 在 MSW 启动前保存原始请求函数，仅用于访问本地 Git 服务。
const localRequest = request
const api = 'https://api.github.com'
const user = api + '/user'
const repository = api + '/repos/tester/health'
const error = status => new Response(null, { status })

export const server = setupServer(
  http.get('https://registry.npmjs.org/-/ping', () => error(503)),
  http.get('https://registry.npmmirror.com/-/ping', () => new Response()),
  http.get(user, ({ request }) => {
    switch (request.headers.get('authorization')) {
      case 'Bearer test_other_pat': return Response.json({ login: 'other', id: 2 })
      case 'Bearer test_pat':
      case 'Bearer test_renewed_pat': return Response.json({ login: 'tester', id: 1 })
      default: return error(401)
    }
  }),
)

// 每个用例单独控制远端内容和故障，Git 数据仍经真实的 git http-backend 传输。
export async function createGithub(root, { root: templates, port }, template) {
  const remotePath = join(root, 'tester', 'health.git')
  const copy = name => cp(join(templates, name), remotePath, { recursive: true })
  if (template !== 'missing') await copy(template)
  const info = () => existsSync(remotePath)
    ? Response.json({ full_name: 'tester/health', default_branch: 'trunk' })
    : error(404)
  let creates = 0
  server.use(
    http.get(repository, info),
    http.post(api + '/user/repos', async ({ request }) => {
      assert.deepEqual(await request.json(), { name: 'health', private: true })
      creates++
      await copy('empty')
      return info()
    }),
    http.get(repository + '/compare/:refs', ({ params }) => {
      const [candidate, tip] = params.refs.split('...')
      try {
        git(remotePath, 'merge-base', '--is-ancestor', candidate, tip)
        return Response.json({ status: 'ahead' })
      } catch {
        return error(404)
      }
    }),
  )
  return {
    remotePath,
    createCount: () => creates,
    removeRemote: () => rm(remotePath, { recursive: true }),
    unavailableOnce: () => server.use(http.get(user, () => error(503), { once: true })),
    expireAuthorization: () => server.use(http.get(user, ({ request }) =>
      request.headers.get('authorization') === 'Bearer test_pat' ? error(401) : undefined)),
    ...redirectGit(root, port),
  }
}

// 只重定向 Git 的 HTTPS 请求，保留客户端的超时、认证和流式处理逻辑。
function redirectGit(root, port) {
  let mode = 'normal'
  let pushes = 0
  let refs = 0
  let pendingResponse
  vi.spyOn(https, 'request').mockImplementation((options, callback) => {
    assert.equal(options.hostname, 'github.com')
    const path = options.path
    const push = path.endsWith('/git-receive-pack')
    if (push) pushes++
    if (path.includes('/info/refs')) refs++
    if (path.includes('/info/refs') && mode === 'timeoutRefs') {
      assert.equal(options.timeout, 5_000)
      const req = new EventEmitter()
      req.abort = () => {}
      req.end = () => queueMicrotask(() => req.emit('timeout'))
      return req
    }
    const headers = { ...options.headers }
    if (mode.path && path.split('?')[0].endsWith(mode.path)) headers['x-test-status'] = mode.status
    if (mode === 'challenge' || (push && mode === 'lost')) headers['x-test-mode'] = mode
    if (mode === 'failFirstClone' && path.endsWith('/git-upload-pack')) {
      headers['x-test-status'] = 503
      mode = 'normal'
    }
    return localRequest({
      ...options, protocol: 'http:', hostname: '127.0.0.1', port, headers,
      path: '/' + basename(root) + path,
    }, response => {
      if (push && mode === 'hold') pendingResponse = () => callback(response)
      else callback(response)
    })
  })
  return {
    mode: value => { mode = value },
    pushCount: () => pushes,
    refRequests: () => refs,
    pendingResponse: () => pendingResponse,
  }
}
