import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, test, vi } from 'vitest'
import { SYNC_STATUS_EVENT } from '../src_host/types.ts'
import { useConnectPush, usePush } from '../src_client/api-push.ts'

const other = vi.fn()

function Feedback({ listener, second }) {
  usePush(SYNC_STATUS_EVENT, listener)
  usePush(SYNC_STATUS_EVENT, second)
  usePush('other', other)
  return null
}

function Panel({ listener, second }) {
  useConnectPush()
  return listener ? createElement(Feedback, { listener, second }) : null
}

test('多次订阅共用连接，更新回调不重复订阅，重新挂载恢复最新状态', () => {
  let source
  let connections = 0
  vi.stubGlobal('EventSource', class extends EventTarget {
    constructor(url) {
      super()
      expect(url).toBe('api/dsh-health/client/push')
      source = this
      connections++
    }
    close = vi.fn()
  })
  // 组件只运行 Hook，不渲染 DOM 节点。
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('window', { HTMLIFrameElement: class {} })
  const container = Object.assign(new EventTarget(), {
    nodeType: 1, tagName: 'DIV', ownerDocument: new EventTarget(),
  })
  const root = createRoot(container)
  const second = vi.fn()
  const render = listener => act(() => root.render(createElement(Panel, { listener, second })))
  const send = (data, event = SYNC_STATUS_EVENT) =>
    source.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ event, data }) }))

  render()
  send({ status: 'commit' })
  const listener = vi.fn()
  render(listener)
  expect(listener).toHaveBeenCalledWith({ status: 'commit' })
  const updated = vi.fn()
  render(updated)
  expect(updated).not.toHaveBeenCalled()
  send({ status: 'push' })
  expect(updated).toHaveBeenCalledWith({ status: 'push' })
  expect(listener).toHaveBeenCalledTimes(1)
  send(false, 'other')
  expect(other).toHaveBeenCalledWith(false)
  source.dispatchEvent(new Event('error'))
  expect(updated).toHaveBeenCalledTimes(1)
  render()

  const failure = { status: 'error', error: 'syncPushFailed' }
  source.dispatchEvent(new Event('open'))
  send(failure)
  expect(updated).toHaveBeenCalledTimes(1)
  expect(second).toHaveBeenCalledTimes(2)
  render(listener)
  expect(listener).toHaveBeenLastCalledWith(failure)
  expect(connections).toBe(1)
  act(() => root.unmount())
  expect(source.close).toHaveBeenCalledOnce()
})
