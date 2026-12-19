// 在真实 Loader 中提供 Health 依赖的服务，输出插件实际注册的路由。
export function apply(ctx) {
  ctx.provide('connection', {
    fetch: {
      register(route) {
        console.log(route.path)
        return () => {}
      },
    },
  })
  ctx.provide('credentials', { async readRecord() {} })
  for (const name of ['workspaceRegistry', 'sessionController', 'agents', 'subagents', 'sessionQuery', 'sessions', 'permissionPresets']) {
    ctx.provide(name, {})
  }
}
