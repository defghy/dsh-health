import React, { useEffect, useRef } from 'react'
import { useLocation } from 'react-router'
import { Modal as AntModal, type ModalShowProps, type PopupProps } from 'antd-mobile'
import { renderImperatively } from 'antd-mobile/es/utils/render-imperatively'
import { AppContext, appEl, useApp } from '@client/global'

type PopupOptions<P, Props = Omit<P, 'close'>> = Pick<PopupProps, 'className' | 'mask' | 'position' | 'afterClose'> & {
  content: React.ComponentType<P>
} & ({} extends Props ? { props?: Props } : { props: Props })

type ModalOptions = {
  title: string
  content: ModalShowProps['content']
  confirmText?: string
}

type AlertOptions = ModalOptions & { onConfirm?: () => void | Promise<void> }
type ConfirmOptions = ModalOptions & { danger?: boolean }
type ConfirmResult = 'confirm' | 'cancel'

// Modal 不会转发 aria-label，在挂载容器上标记对话框。
function modalContainer(title: string) {
  const container = document.createElement('div')
  container.setAttribute('role', 'dialog')
  container.setAttribute('aria-label', title)
  appEl.appendChild(container)
  return { getContainer: container, afterClose: () => container.remove() }
}

export function useModal() {
  const app = useApp()
  const { t } = app
  const location = useLocation()
  const closes = useRef(new Set<() => void>())

  useEffect(() => {
    const active = closes.current
    return () => {
      active.forEach(close => close())
      active.clear()
    }
  }, [location.key])

  function show(title: string, options: ModalShowProps) {
    const { close } = AntModal.show({
      ...modalContainer(title),
      title,
      closeOnAction: true,
      ...options,
      onClose: () => {
        closes.current.delete(close)
        options.onClose?.()
      },
    })
    closes.current.add(close)
  }

  function alert({ title, content, confirmText = t(`确定`), onConfirm }: AlertOptions) {
    return new Promise<void>(resolve => {
      show(title, {
        content,
        actions: [{ key: 'confirm', text: confirmText, primary: true }],
        onAction: onConfirm,
        onClose: resolve,
      })
    })
  }

  function confirm({ title, content, confirmText = title, danger }: ConfirmOptions) {
    return new Promise<ConfirmResult>(resolve => {
      let result: ConfirmResult = 'cancel'
      show(title, {
        content,
        actions: [
          { key: 'confirm', text: confirmText, primary: true, danger, onClick: () => { result = 'confirm' } },
          { key: 'cancel', text: t(`取消`), className: 'health-modal-cancel' },
        ],
        onClose: () => resolve(result),
      })
    })
  }

  // 指令式弹层挂载在独立的 React 根节点，需要重新提供应用上下文。
  function popup<P extends { close: () => void }>(options: PopupOptions<P>) {
    const { content: Content, props, position = 'right', afterClose, ...popupProps } = options
    const { close } = renderImperatively(
      <AntPopup {...popupProps} position={position} getContainer={() => appEl} afterClose={() => {
        closes.current.delete(close)
        afterClose?.()
      }}>
        <AppContext value={app}>
          <Content {...props as P} close={() => close()} />
        </AppContext>
      </AntPopup>
    )
    closes.current.add(close)
    return { close }
  }

  return { confirm, alert, popup }
}
