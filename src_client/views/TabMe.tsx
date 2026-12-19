import React from 'react'
import { useApp } from '@client/global'
import { useNavigate } from 'react-router'
import { activateKeyboardAction } from '@client/components/Controls'
import { useGithub } from '@client/store/github'
import menuCss from './TabMe.css?inline'

/** 「我的」页，提供患者管理和 GitHub 绑定入口。 */
export function TabMe() {
  const { t } = useApp()
  const navigate = useNavigate()
  const githubLogin = useGithub(state => state.binding?.user?.login)

  return (
    <div className="health-stack" onKeyDown={activateKeyboardAction}>
      <AntCard className="health-card health-menu">
        <AntList>
          <AntList.Item className="health-keyboard-action" tabIndex={0} onClick={() => navigate('/me/patients')}>
            {t(`患者管理`)}
          </AntList.Item>
          <AntList.Item className="health-keyboard-action" tabIndex={0} extra={githubLogin ?? t(`未绑定`)}
            onClick={() => navigate('/github-binding', { state: { fromMe: true, step: 1 } })}>
            {t(`GitHub 绑定`)}
          </AntList.Item>
        </AntList>
      </AntCard>
      <style>{menuCss}</style>
    </div>
  )
}
