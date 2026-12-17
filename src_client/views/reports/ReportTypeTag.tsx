import React from 'react'
import { useApp } from '@client/global'
import type { ReportType } from '@host/types'
import { reportMeta } from './reportModel'

type Props = { type: ReportType } & (
  | { size?: 'mini' }
  | { size: 'small'; checked: boolean; onClick: () => void }
)

export function ReportTypeTag(props: Props) {
  const { t } = useApp()
  const { color, label } = reportMeta[props.type]
  const text = t(label)
  if (props.size === 'small') {
    const { checked, onClick } = props
    return (
        <AntButton size="mini" aria-pressed={checked} onClick={onClick}
        style={{ '--border-color': color, '--background-color': checked ? color : 'transparent',
            '--text-color': checked ? '#fff' : color }}>
        {checked && '✓ '}{text}
        </AntButton>
    )
  }
  return <AntTag color={color}>{text}</AntTag>
}
