import type { Context } from '@deepseek-ai/cordis'
import { resetBinding, resumeBinding } from './binding'
import { resetGitHubSettings } from './store/github'
import { initCtx } from './global'
import './routes'

export const inject = ['connection', 'credentials', 'workspaceRegistry']

export function apply(ctx: Context) {
  ctx.effect(() => initCtx(ctx), 'health: Host context')
  ctx.effect(() => {
    void resumeBinding().catch(() => undefined)
    return () => {
      resetBinding()
      resetGitHubSettings()
    }
  }, 'health: GitHub settings and repository sync')
}
