import React from 'react'
import type { PrescriptionItem } from '@host/types'
import { hasText, useFields } from './shared'

export function Medicines({ items }: { items: PrescriptionItem[] }) {
  const fields = useFields()
  return <>{items?.map((item, index) => {
    const usage = hasText(item.usage) ? item.usage
      : [item.dose, item.frequency, item.route, item.duration].filter(hasText).join(' ')
    return <article key={index}>
      <strong>{item.name}</strong>
      {usage && <p>{usage}</p>}
      <dl>{fields(item, ['specification', 'quantity', 'notes'])}</dl>
    </article>
  })}</>
}
