import React, { useId, useState } from 'react'
import type { FormEvent } from 'react'
import { RequiredInput } from '../../components/Controls'
import type { Translate } from '../../components/Controls'

export function GithubAuth({ t, busy, onAuthorize }: { t: Translate; busy: boolean; onAuthorize: (pat: string) => void }) {
  const patId = useId()
  const [pat, setPat] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onAuthorize(pat)
    setPat('')
  }

  return (
    <form className="health-stack" onSubmit={submit} autoComplete="off">
      <label htmlFor={patId}>{t('pat')}</label>
      <RequiredInput id={patId} name="pat" type="password" value={pat} onChange={setPat}
        disabled={busy} describedBy={`${patId}-help`} />
      <p id={`${patId}-help`} className="health-muted">{t('patPermissions')}</p>
      <div className="health-actions">
        <AntButton type="submit" color="primary" disabled={busy}>{t('authorize')}</AntButton>
        <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">{t('createFineGrainedPat')}</a>
        <a href="https://github.com/settings/tokens/new?description=DSH%20Health" target="_blank" rel="noreferrer">{t('createClassicPat')}</a>
      </div>
    </form>
  )
}
