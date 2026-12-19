import { afterAll, afterEach, beforeAll, vi } from 'vitest'
import { server } from './helpers/github.mjs'

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  server.resetHandlers()
})
afterAll(() => server.close())
