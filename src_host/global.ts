import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-credentials'
import type {} from '@deepseek-ai/dsh-workspace'
import PQueue from 'p-queue'

export const REPO_BRANCH = 'main'

// 串行处理仓库绑定和业务数据操作，Git 同步由独立队列处理。
export const repoQueue = new PQueue({ concurrency: 1 })

export let ctx: Context | undefined
export function initCtx(newCtx: Context) {
  ctx = newCtx

  // 初始化ctx通知
  onInitHandlers.forEach(handler => handler(ctx))

  return () => {
    ctx = undefined
  }
}

export function getCtx(): Context {
  if (!ctx) throw new Error('DSH Health Host context has not been initialized')
  return ctx
}

const onInitHandlers = []
export function onInitCtx(callback: (newCtx: Context) => void) {
  onInitHandlers.push(callback)
}
