import React from 'react'
import { addDays, lightFormat, subDays } from 'date-fns'
import enUS from 'antd-mobile/es/locales/en-US'
import zhCN from 'antd-mobile/es/locales/zh-CN'
import { appEl, useApp } from '@client/global'

export type DateRange = [Date, Date]

type Props = {
  value: DateRange | null
  bounds: DateRange
  showFormat?: string
  shortcuts: { title: string, range: () => DateRange | null }[]
  onChange: (range: DateRange | null) => void
}

// 修改任一端时，另一端至少与它相隔一个自然日。
export function DateRangePicker({ value, bounds, shortcuts, onChange, showFormat = 'YYYY-MM-DD' }: Props) {
  const { t } = useApp()
  const [min, max] = bounds
  const [start, end] = value ?? bounds
  const format = showFormat.replace(/[YD]/g, token => token.toLowerCase())

  function select(range: DateRange | null) {
    if (!range || range[0] < range[1]) onChange(range)
  }

  function picker(date: Date, title: string, from: Date, to: Date, confirm: (day: Date) => void) {
    return <AntDatePicker title={title} value={date} min={from} max={to} onConfirm={confirm}
      getContainer={() => appEl} destroyOnClose closeOnMaskClick mouseWheel>
      {(_, actions) => <AntButton size="small" onClick={actions.open} aria-label={title}>
        {value ? lightFormat(date, format) : title} ▾
      </AntButton>}
    </AntDatePicker>
  }

  return <AntConfigProvider locale={t('reportLocale') === 'en' ? enUS : zhCN}>
    <div className="health-actions date-range-picker">
      {picker(start, t('开始日期'), min, subDays(end, 1), day => select([day, end]))}
      {t('至')}
      {picker(end, t('结束日期'), addDays(start, 1), max, day => select([start, day]))}
      {shortcuts.map(({ title, range }) =>
        <AntButton key={title} size="small" onClick={() => select(range())}>{title}</AntButton>
      )}
    </div>
  </AntConfigProvider>
}
