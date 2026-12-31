import React, { createContext, useContext, useEffect, useState } from 'react'
import type { PopupProps } from 'antd-mobile'
import { appEl } from '@client/global'

type PopupOptions<P, Props = Omit<P, 'close'>> = Pick<PopupProps, 'className' | 'mask' | 'position' | 'afterClose'> & {
  content: React.ComponentType<P>
} & ({} extends Props ? { props?: Props } : { props: Props })

const PopupContext = createContext<React.Dispatch<React.SetStateAction<React.ReactElement[]>> | null>(null)
let popupId = 0

// 在主面板的 React 树内渲染所有弹窗，保留 DSH 会话和路由上下文。
export function PopupProvider({ children }: React.PropsWithChildren) {
  const [popups, setPopups] = useState<React.ReactElement[]>([])
  return <PopupContext value={setPopups}>{children}{popups}</PopupContext>
}

// 挂载后再显示，保留 AntPopup 的入场动画。
function PopupLayer({ signal, ...props }: PopupProps & { signal: AbortSignal }) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    if (signal.aborted) return props.afterClose()
    setVisible(true)
    const hide = () => setVisible(false)
    signal.addEventListener('abort', hide)
    return () => signal.removeEventListener('abort', hide)
  }, [signal])
  return <AntPopup {...props} visible={visible} getContainer={() => appEl} />
}

export function usePopup(closes: React.RefObject<Set<() => void>>) {
  const setPopups = useContext(PopupContext)!

  // 关闭动画结束后移除对应弹窗，保留其他已打开的弹窗。
  return function popup<P extends { close: () => void }>(options: PopupOptions<P>) {
    const { content: Content, props, position = 'right', afterClose, ...popupProps } = options
    const controller = new AbortController()
    const close = () => controller.abort()
    const element = (
      <PopupLayer key={++popupId} {...popupProps} position={position} signal={controller.signal} afterClose={() => {
        closes.current.delete(close)
        setPopups(items => items.filter(item => item !== element))
        afterClose?.()
      }}>
        <Content {...props as P} close={close} />
      </PopupLayer>
    )
    setPopups(items => [...items, element])
    closes.current.add(close)
    return { close }
  }
}
