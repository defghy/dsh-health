import { lstat } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import { onInitCtx } from '../global'
import { getHealthRepositoriesDirectory } from '../paths'
import type { WorkspaceRequest, WorkspaceResult } from '../types'
import { parseReqQuery } from './utils'

onInitCtx(ctx => {
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/dsh-health/workspace',
    methods: ['POST'],
    requestBody: 'buffered',
    async fetch(request) {
      const payload = await parseReqQuery<WorkspaceRequest>(request)
      const failure = { ok: false, error: 'workspaceCreateFailed' } satisfies WorkspaceResult
      if (payload?.action !== 'create' || typeof payload.localProjectPath !== 'string' || !isAbsolute(payload.localProjectPath)) {
        return Response.json(failure, { status: 400 })
      }

      const directory = getHealthRepositoriesDirectory()
      const localProjectPath = resolve(payload.localProjectPath)
      if (relative(directory, dirname(localProjectPath)) !== '') return Response.json(failure, { status: 400 })

      try {
        // 只登记 Health 项目目录，避免跟随指向其他目录的符号链接。
        if (!(await lstat(directory)).isDirectory() || !(await lstat(localProjectPath)).isDirectory()) {
          return Response.json(failure)
        }
        const title = '健康管理'
        const workspace = await ctx.workspaceRegistry.create(localProjectPath, title)
        if (workspace.title !== title) await workspace.setTitle(title)
        return Response.json({ ok: true } satisfies WorkspaceResult)
      } catch {
        return Response.json(failure)
      }
    },
  }), 'health: workspace route')
})
