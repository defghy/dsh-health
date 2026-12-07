结论先说：**在 DSH 里做插件，优先选 Ant Design Mobile（`antd-mobile` v5）**。但有一个前提要先说清楚：DSH 的插件 UI 是在宿主页面里渲染的 React 组件，不是在 iframe 里运行，所以选型会和普通 H5 项目不太一样。

## 为什么是 antd-mobile

选 antd-mobile 的具体理由：

- DSH 客户端用的是 **React 18.2**，antd-mobile v5 正好在支持范围内，不需要处理 React 19 那套 `unstableSetRender` 适配。
- 组件覆盖全（列表、表单、Popup、Toast、Dialog、Picker、Tabs、SwipeAction 等），中文文档和示例最全。
- 用 **CSS 变量**做主题（`--adm-color-primary` 等），可以把 DSH 的 `--dsw-alias-*` 主题 token 映射进去，至少能跟上明暗主题。
- 支持 tree-shaking，按需引入后体积可控；MIT 协议。

## 但先确认一件事

DSH 文档明确要求：**插件 UI 要继承宿主主题，不要 iframe，不要往 `document.body` 里塞东西**。所以分两种情况：

1. **插件本身就是 DSH 的一个面板/页面**（侧边栏、设置页、Chat 行内卡片）  
   → 不建议引入整套移动端库。移动端组件默认按 375px、触摸操作设计，放进 DSH 的桌面布局会显得突兀，而且主题、圆角、间距都对不上。这种场景直接用 `--dsw-alias-*` token 手写几个控件，反而最省事、最一致。

2. **插件里要展示一个“手机屏幕”里的内容**（H5 预览、演示、原型、移动端页面编辑器）  
   → 这种情况 antd-mobile 就非常合适，把它限制在你自己画的 375px 手机框容器里即可。

当前插件是第 2 种，选 antd-mobile。

## 在 DSH 里接 antd-mobile 的四个坑

1. **必须打包进 `client.js`**：DSH 客户端模块只提供 React 基线模块，不能从 CDN 拉 UMD，也不能 `require` 宿主的 UI 包。用 esbuild/tsdown 把 antd-mobile 和你的组件打成单文件 CJS 工厂，`react`/`react-dom` 标记为 external。
2. **CSS 要自己注入并清理**：打包时把 antd-mobile 的 CSS 作为字符串内联，在 `apply` 里插入 `<style>`，并返回 cleanup（`ctx.effect`）。插件卸载或热重载时不能留下全局样式。
3. **Portal 要收进容器**：`Popup`、`Toast`、`Dialog` 默认挂到 `document.body`，会盖住宿主 UI、和宿主弹层的 z-index 打架。给它们传 `getContainer` 指到你自己的根节点，或改用非 Portal 的展示方式。
4. **主题变量就近覆盖**：把 `--adm-color-primary`、`--adm-color-background`、`--adm-color-text` 等挂在你插件根容器上，值引用 `var(--dsw-alias-*)`，不要改 `:root`，否则会影响整个 DSH。

另外一个现实问题：整库全量引入大约 200KB 级别（压缩前），而插件 bundle 是打开页面时懒加载的；只引用的组件越少越好。
尝试使用vite的unresolve解决部分引入问题