import { runLoaderSmoke } from '@deepseek-ai/dsh-loader-smoke'
import { symlink, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { expect, test } from 'vitest'

test('Cordis Loader mounts the built Health plugin and registers its routes', async () => {
  const bin = resolve('node_modules/@deepseek-ai/cordis/bin.js')
  const result = await runLoaderSmoke({
    label: 'dsh-health',
    mode: 'lib',
    binScript: bin,
    libBinScript: bin,
    configPath: 'cordis.yml',
    tsconfigPath: resolve('tsconfig.json'),
    tempDirPrefix: 'health-loader-',
    async prepare(cwd) {
      await symlink(resolve('node_modules'), join(cwd, 'node_modules'), 'dir')
      await writeFile(join(cwd, 'cordis.yml'), JSON.stringify([
        { id: 'services', name: new URL('./helpers/services.mjs', import.meta.url).href },
        { id: 'health', name: new URL('../index.js', import.meta.url).href },
      ]))
    },
  })
  expect(result.stderr).toBe('')
  expect(result.stdout.trim().split(/\r?\n/).sort()).toEqual(
    ['client/push', 'github/auth', 'github/repo', 'medical', 'patients', 'sync', 'workspace'].map(path => '/api/dsh-health/' + path),
  )
})
