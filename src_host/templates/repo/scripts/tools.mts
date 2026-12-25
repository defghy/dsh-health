// 本文件只放浏览器和 Node.js 通用的纯函数。

// 标准 JSON 数组，顶层每条记录独占一行。
export const JSONL = {
  parse: JSON.parse,
  stringify(records: readonly unknown[]) {
    if (!records.length) return '[]'
    return '[\n' + records.map(record => JSON.stringify(record) ?? 'null').join(',\n') + '\n]'
  },
}
