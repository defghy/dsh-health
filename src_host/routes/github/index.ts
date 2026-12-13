import { onInitCtx } from '@host/global'
import { handleAuthorization } from './auth'
import { handleRepository } from './repo'

onInitCtx(ctx => {
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/dsh-health/github/auth',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: handleAuthorization,
  }), 'health: GitHub authorization route')
  ctx.effect(() => ctx.connection.fetch.register({
    path: '/api/dsh-health/github/repo',
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: handleRepository,
  }), 'health: GitHub repository route')
})
