import React from 'react'
import type { Translate } from '../components/Controls'

export function TabUploadMed({ t }: { t: Translate }) {
  return (
    <div className="health-stack">
      {[['uploadFile', 'uploadFileHelp'], ['uploadFolder', 'uploadFolderHelp']].map(([name, description]) => (
        <section className="health-card health-stack" key={name}>
          <h2>{t(name)}</h2>
          <p className="health-muted">{t(description)}</p>
          <div className="health-actions"><button type="button" disabled>{`${t(name)} · ${t('unavailable')}`}</button></div>
        </section>
      ))}
    </div>
  )
}
