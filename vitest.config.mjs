import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    silent: 'passed-only',
    globalSetup: './tests/global-setup.mjs',
    setupFiles: ['./tests/setup.mjs'],
    unstubEnvs: true,
  },
})
