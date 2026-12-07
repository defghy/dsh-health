import React, { useId } from 'react'
import type { FormEvent } from 'react'
import type { Translate } from '../../components/Controls'

export function GithubAuth({ t, busy, onAuthorize }: { t: Translate; busy: boolean; onAuthorize: (pat: string) => void }) {
  const patId = useId()

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const input = event.currentTarget.elements.namedItem('pat') as HTMLInputElement
    onAuthorize(input.value)
    input.value = ''
  }

  return (
    <form className="health-stack" onSubmit={submit} autoComplete="off">
      <label htmlFor={patId}>{t('pat')}</label>
      <input id={patId} name="pat" type="password" required disabled={busy} aria-describedby={`${patId}-help`} />
      <p id={`${patId}-help`} className="health-muted">{t('patPermissions')}</p>
      <div className="health-actions">
        <button type="submit" className="health-primary" disabled={busy}>{t('authorize')}</button>
        <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">{t('createFineGrainedPat')}</a>
        <a href="https://github.com/settings/tokens/new?description=DSH%20Health" target="_blank" rel="noreferrer">{t('createClassicPat')}</a>
      </div>
    </form>
  )
}
