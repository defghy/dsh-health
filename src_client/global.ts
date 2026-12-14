// 健康面板为单实例，React 在根节点卸载时传入 null。
export let appEl: HTMLElement | null = null

export function setAppEl(node: HTMLElement | null) {
  appEl = node
}
