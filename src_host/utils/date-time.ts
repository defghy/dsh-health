import { lightFormat } from 'date-fns'
import type { DateTime } from '@host/types'

export function formatDateTime(date: Date): DateTime {
  return lightFormat(date, 'yyyy-MM-dd HH:mm') as DateTime
}
