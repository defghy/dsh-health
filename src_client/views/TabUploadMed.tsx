import React from 'react'
import type { Translate } from '../components/Controls'

/** 上传页，展示文件和文件夹两个暂未开放的上传入口。 */
export function TabUploadMed({ t }: { t: Translate }) {
  return (
    <div className="health-stack">
      {[['uploadFile', 'uploadFileHelp'], ['uploadFolder', 'uploadFolderHelp']].map(([name, description]) => (
        <AntCard className="health-card" bodyClassName="health-stack" key={name}>
          <h2>{t(name)}</h2>
          <p className="health-muted">{t(description)}</p>
          <div className="health-actions"><AntButton disabled>{`${t(name)} · ${t('unavailable')}`}</AntButton></div>
        </AntCard>
      ))}
    </div>
  )
}
