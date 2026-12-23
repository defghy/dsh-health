import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    silent: 'passed-only',
    globalSetup: './tests/global-setup.mjs',
    setupFiles: ['./tests/setup.mjs'],
    unstubEnvs: true,
  },
})
