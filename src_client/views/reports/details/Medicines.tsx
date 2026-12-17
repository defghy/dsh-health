import React from 'react'
import type { PrescriptionItem } from '@host/types'
import { hasText, Fields } from './shared'

export function Medicines({ items }: { items: PrescriptionItem[] }) {
  return <>{items?.map((item, index) => {
    const usage = hasText(item.usage) ? item.usage
      : [item.dose, item.frequency, item.route, item.duration].filter(hasText).join(' ')
    return <article key={index}>
      <strong>{item.name}</strong>
      {usage && <p>{usage}</p>}
      <dl><Fields data={item} keys={['specification', 'quantity', 'notes']} /></dl>
    </article>
  })}</>
}
