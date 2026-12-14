import { Modal as AntModal } from 'antd-mobile'
import { appEl } from '@client/global'
import type { Translate } from './Controls'

type ModalOptions = {
  title: string
  content: string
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

export function useModal(t: Translate) {
  function alert({ title, content, confirmText = t('ok'), onConfirm }: AlertOptions) {
    return AntModal.alert({ ...modalContainer(title), title, content, confirmText, onConfirm })
  }

  function confirm({ title, content, confirmText = title, danger }: ConfirmOptions) {
    return new Promise<ConfirmResult>(resolve => {
      let result: ConfirmResult = 'cancel'
      AntModal.show({
        ...modalContainer(title),
        title,
        content,
        closeOnAction: true,
        actions: [
          { key: 'confirm', text: confirmText, primary: true, danger, onClick: () => { result = 'confirm' } },
          { key: 'cancel', text: t('cancel'), className: 'health-modal-cancel' },
        ],
        onClose: () => resolve(result),
      })
    })
  }

  return { confirm, alert }
}
