import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { git, gitIdentity } from './helpers/git.mjs'

// 预建几种远端仓库，每个用例只复制自己需要的版本。
async function prepare(root, name, branch = 'main') {
  const remotePath = join(root, name)
  git(root, 'init', '--bare', '-b', branch, remotePath)
  git(remotePath, 'config', 'http.receivepack', 'true')
  if (name === 'empty') return
  const seed = join(root, name + '-seed')
  await mkdir(seed)
  git(seed, 'init', '-b', branch)
  await mkdir(join(seed, 'users', 'alice'), { recursive: true })
  await writeFile(join(seed, 'users', 'alice', 'report.txt'), 'synthetic test report')
  await writeFile(join(seed, 'user.json'), '[{"key":"alice","name":"Alice"}]\n')
  await copyFile(new URL('../src_host/templates/repo/package.json', import.meta.url), join(seed, 'package.json'))
  await copyFile(new URL('../src_host/templates/repo/gitignore.template', import.meta.url), join(seed, '.gitignore'))
  git(seed, 'add', '.')
  git(seed, 'commit', '-m', 'Initial test data')
  git(seed, 'push', remotePath, branch)
}

// 共享 Git HTTP 后端，URL 的第一级目录对应各用例的独立临时目录。
function gitServer(root) {
  return http.createServer((request, response) => {
    const url = new URL(request.url, 'http://localhost')
    const mode = request.headers['x-test-mode']
    const status = request.headers['x-test-status']
    if (status) {
      response.writeHead(Number(status)).end()
      request.resume()
      return
    }
    if (mode === 'challenge' && !request.headers.authorization) {
      response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Git"' }).end()
      request.resume()
      return
    }
    let pushError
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
      if (!code && mode === 'lost') {
        response.destroy()
        return
      }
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
    })
  })
}

export default async function setup(project) {
  const root = await mkdtemp(join(tmpdir(), 'health-git-'))
  const server = gitServer(root)
  async function cleanup() {
    server.closeAllConnections()
    if (server.listening) await new Promise(resolve => server.close(resolve))
    await rm(root, { recursive: true, force: true, maxRetries: 5 })
  }
  try {
    await prepare(root, 'empty')
    await prepare(root, 'seeded')
    await prepare(root, 'trunk', 'trunk')
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    project.provide('gitServer', { root, port: server.address().port })
    return cleanup
  } catch (error) {
    await cleanup()
    throw error
  }
}
