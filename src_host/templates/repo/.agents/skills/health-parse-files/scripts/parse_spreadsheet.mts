import { createRequire } from 'node:module'
import { basename, join } from 'node:path'
import { ensureDirectory, writeText } from '../../common/scripts/files.mts'

const xlsx = createRequire(import.meta.url)('xlsx')
const filename = basename(process.argv[2])
const workbook = xlsx.readFile(join('raw', filename), {
  codepage: /\.(csv|tsv)$/i.test(filename) ? 65001 : undefined,
  dense: false,
  cellFormula: true,
  cellNF: true,
  cellStyles: true,
  cellDates: true,
  sheetStubs: true,
})

const cache = join('.cache', 'xlsx')
await ensureDirectory('.cache')
await ensureDirectory(cache)
const output = join(cache, filename + '.json')
await writeText(output, JSON.stringify(workbook), cache)
console.log(output)
