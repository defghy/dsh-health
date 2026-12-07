import React from 'react'
import type { Translate } from '../components/Controls'

export function TabMedInfo({ t }: { t: Translate }) {
  return <section className="health-card"><p>{t('recordsEmpty')}</p></section>
}
