import React from 'react'
import { useNavigate } from 'react-router'
import { activateKeyboardAction } from '@client/components/Controls'
import type { Translate } from '@client/components/Controls'
import { useGithub } from '@client/store/github'
import menuCss from './TabMe.css?inline'

/** 「我的」页，提供患者管理和 GitHub 绑定入口。 */
export function TabMe({ t }: { t: Translate }) {
  const navigate = useNavigate()
  const githubLogin = useGithub(state => state.binding?.user?.login)

  return (
    <div className="health-stack" onKeyDown={activateKeyboardAction}>
      <AntCard className="health-card health-menu">
        <AntList>
          <AntList.Item className="health-keyboard-action" tabIndex={0} onClick={() => navigate('/me/patients')}>
            {t('patients')}
          </AntList.Item>
          <AntList.Item className="health-keyboard-action" tabIndex={0} extra={githubLogin ?? t('githubUnbound')}
            onClick={() => navigate('/github-binding', { state: { fromMe: true, step: 1 } })}>
            {t('githubBinding')}
          </AntList.Item>
        </AntList>
      </AntCard>
      <style>{menuCss}</style>
    </div>
  )
}
