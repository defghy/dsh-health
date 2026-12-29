import type { DateTime } from '../types/health.ts'

// 本文件只放浏览器和 Node.js 通用的纯函数。

// 标准 JSON 数组，顶层每条记录独占一行。
export const JSONL = {
  parse: JSON.parse,
  stringify(records: readonly unknown[]) {
    if (!records.length) return '[]'
    return '[\n' + records.map(record => JSON.stringify(record) ?? 'null').join(',\n') + '\n]'
  },
}

// 按本地时区保留到分钟。
export function formatDateTime(date: Date): DateTime {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000)
  return local.toISOString().slice(0, 16).replace('T', ' ') as DateTime
}

export function validTime(value: string) {
  if (typeof value !== 'string') return false
  const date = new Date(value.replace(' ', 'T'))
  return date.getTime() <= Date.now() && formatDateTime(date) === value
}
