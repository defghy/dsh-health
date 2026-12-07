import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { CSSOptions } from 'vite'

type PostcssPlugin = NonNullable<Extract<CSSOptions['postcss'], object>['plugins']>[number]

const admGlobalCss = fileURLToPath(new URL('./adm-global.css', import.meta.url))

export const replaceAntdMobileGlobalCss: PostcssPlugin = {
  postcssPlugin: 'replace-antd-mobile-global-css',
  async Once(root, { postcss, result }) {
    const file = root.source?.input.file?.split('?')[0]
    if (!file?.includes('/antd-mobile/')) return

    if (file.endsWith('/bundle/style.css')) {
      // The prebuilt bundle starts with the package's standalone global rules.
      const upstreamPath = resolve(dirname(file), '../es/global/global.css')
      const upstream = postcss.parse(await readFile(upstreamPath, 'utf8'), { from: upstreamPath })
      const globalRules = upstream.nodes.filter(rule => rule.type === 'rule')
      const bundledRules = root.nodes.slice(0, globalRules.length)
      const selectorKey = (selector: string) => selector.replace(/\s*,\s*/g, ',').replace(/['"]/g, '')
      if (bundledRules.length !== globalRules.length || !bundledRules.every((rule, index) =>
        rule.type === 'rule' && selectorKey(rule.selector) === selectorKey(globalRules[index].selector)
      )) throw root.error('Could not identify the global rules in antd-mobile/bundle/style.css')
      bundledRules.forEach(rule => rule.remove())
    } else if (file.endsWith('/global/global.css')) {
      root.removeAll()
    } else {
      return
    }

    root.prepend(postcss.parse(await readFile(admGlobalCss, 'utf8'), { from: admGlobalCss }))
    result.messages.push({ type: 'dependency', plugin: 'replace-antd-mobile-global-css', file: admGlobalCss, parent: file })
  },
}
