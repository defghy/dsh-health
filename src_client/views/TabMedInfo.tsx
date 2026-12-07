import React from 'react'
import type { Translate } from '../components/Controls'

/** 病历页，目前显示病历功能暂未开放的提示。 */
export function TabMedInfo({ t }: { t: Translate }) {
  return <section className="health-card"><p>{t('recordsEmpty')}</p></section>
}
