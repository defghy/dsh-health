import { lstat, mkdir, readFile, rename, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { ensureDirectory, writeJson } from '../../common/scripts/files.mts'
import { pdfCachePath } from './utils.mts'

type Block = { type: 'text', content: string } | { type: 'image', path: string }
type Page = { page: number, blocks: Block[] }
type Part = { x: number, y: number } & ({ text: string, width: number, height: number } | { path: string })
type Crop = { left: number, top: number, width: number, height: number }
type Pixels = { width: number, height: number, kind: number, data: Uint8Array | Uint8ClampedArray }
type PDFPage = import('pdfjs-dist').PDFPageProxy

// 页面坐标以左上角为原点。容忍同一行的轻微纵向偏差，再按横坐标排列。
function orderBlocks(parts: Part[]) {
  parts.sort((a, b) => a.y - b.y)
  const blocks: Block[] = []
  for (let i = 0; i < parts.length;) {
    const first = parts[i]
    const tolerance = 'height' in first ? Math.min(4, first.height * 0.35) : 2
    let end = i + 1
    while (end < parts.length && parts[end].y - first.y <= tolerance) end++
    let right: number | undefined
    for (const part of parts.slice(i, end).sort((a, b) => a.x - b.x)) {
      if ('path' in part) {
        blocks.push({ type: 'image', path: part.path })
        right = undefined
        continue
      }
      const last = blocks.at(-1)
      if (last?.type === 'text') {
        const gap = part.x - (right ?? 0)
        const separator = right === undefined ? '\n' : gap > part.height * 0.8 ? '\t' : gap > part.height * 0.15 ? ' ' : ''
        last.content += separator + part.text
      } else {
        blocks.push({ type: 'text', content: part.text })
      }
      right = part.x + part.width
    }
    i = end
  }
  return blocks
}

// PDF.js 的黑白位图按行补齐字节，sharp 需要每个像素占一个字节。
function unpackMono({ data, width, height }: Pixels) {
  const pixels = Buffer.alloc(width * height)
  const stride = Math.ceil(width / 8)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      pixels[y * width + x] = data[y * stride + (x >> 3)] & (128 >> (x & 7)) ? 255 : 0
    }
  }
  return pixels
}

// 将文字和图片映射到同一个视口。图片按引用复用文件，每个绘制位置都保留一个块。
async function readBlocks(page: PDFPage, directory: string) {
  const { OPS, ImageKind, Util } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const { default: sharp } = await import('sharp')
  const viewport = page.getViewport({ scale: 1 })
  const parts: Part[] = []
  const { items } = await page.getTextContent()
  for (const item of items) {
    if (!('str' in item) || !item.str.trim()) continue
    const [, , c, d, x, baseline] = Util.transform(viewport.transform, item.transform)
    const height = Math.hypot(c, d)
    parts.push({ x, y: baseline - height, width: item.width * page.userUnit, height, text: item.str })
  }

  let count = 0
  // 先排除小图和细长装饰条，再用白底灰度缩略图识别浅色背景。
  async function saveImage(image: Pixels, crop?: Crop) {
    if (!image?.data) throw new Error(`第 ${page.pageNumber} 页图片解码失败`)
    const { width, height, kind } = image
    const size = crop ?? image
    const short = Math.min(size.width, size.height)
    if (short < 300 || Math.max(size.width, size.height) > short * 5) return

    const channels = kind === ImageKind.GRAYSCALE_1BPP ? 1 : kind === ImageKind.RGB_24BPP ? 3 : 4
    const output = sharp(channels === 1 ? unpackMono(image) : image.data, { raw: { width, height, channels } })
    if (crop) output.extract(crop)
    const gray = await output.clone().flatten({ background: 'white' }).greyscale()
      .resize({ width: 800, withoutEnlargement: true }).raw().toBuffer()
    let dark = 0
    for (const value of gray) {
      if (value < 160 && ++dark >= gray.length * 0.001) break
    }
    if (dark < gray.length * 0.001) return

    const name = `${page.pageNumber}-${++count}.png`
    const temporary = join(directory, randomUUID())
    try {
      await output.png().toFile(temporary)
      await rename(temporary, join(directory, name))
    } finally {
      await rm(temporary, { force: true })
    }
    return name
  }

  // 同一张图可能绘制多次，先按本次绘制面积筛选，再复用像素检测结果。
  const saved = new Map<string, string | undefined>()
  async function place(source: string | Pixels, matrix: number[], crop?: Crop) {
    const [a, b, c, d] = matrix
    if (Math.abs(a * d - b * c) < viewport.width * viewport.height * 0.2) return

    let path: string | undefined
    if (typeof source === 'string') {
      if (!saved.has(source)) {
        const objects = source.startsWith('g_') ? page.commonObjs : page.objs
        const image = await new Promise<Pixels>(resolve => objects.get(source, resolve))
        saved.set(source, await saveImage(image))
      }
      path = saved.get(source)
    } else {
      path = await saveImage(source, crop)
    }
    if (!path) return
    const bounds = [Infinity, Infinity, -Infinity, -Infinity]
    Util.axialAlignedBoundingBox([0, 0, 1, 1], matrix, bounds)
    parts.push({ x: bounds[0], y: bounds[1], path })
  }

  // 跟踪 PDF 图形状态栈，包括嵌套表单、重复绘制和 PDF.js 合并的内联图片。
  const { fnArray, argsArray } = await page.getOperatorList()
  const stack: number[][] = []
  let matrix = viewport.transform
  for (const [i, op] of fnArray.entries()) {
    const args = argsArray[i] ?? []
    const [arg, second, third, positions] = args
    if (op === OPS.save || op === OPS.paintFormXObjectBegin) {
      stack.push(matrix)
      if (op === OPS.paintFormXObjectBegin && arg) matrix = Util.transform(matrix, arg)
    } else if (op === OPS.restore || op === OPS.paintFormXObjectEnd) {
      matrix = stack.pop() ?? viewport.transform
    } else if (op === OPS.transform) {
      matrix = Util.transform(matrix, args)
    } else if (op === OPS.paintImageXObject || op === OPS.paintImageXObjectRepeat) {
      if (op === OPS.paintImageXObject) await place(arg, matrix)
      else {
        for (let j = 0; j < positions.length; j += 2) {
          await place(arg, Util.transform(matrix, [second, 0, 0, third, positions[j], positions[j + 1]]))
        }
      }
    } else if (op === OPS.paintInlineImageXObject) {
      await place(arg, matrix)
    } else if (op === OPS.paintInlineImageXObjectGroup) {
      for (const { x, y, w, h, transform } of second) {
        await place(arg, Util.transform(matrix, transform), { left: x, top: y, width: w, height: h })
      }
    }
  }
  return orderBlocks(parts)
}

async function cached(index: string, sourceTime: number) {
  try {
    const info = await lstat(index)
    if (!info.isFile() || info.mtimeMs < sourceTime) return false
    const pages: Page[] = JSON.parse(await readFile(index, 'utf8'))
    if (!Array.isArray(pages) || !pages.length) return false
    for (const [i, page] of pages.entries()) {
      if (page.page !== i + 1 || !Array.isArray(page.blocks)) return false
      for (const block of page.blocks) {
        if (block.type === 'text' && typeof block.content === 'string') continue
        if (block.type !== 'image' || typeof block.path !== 'string') return false
        const name = block.path
        if (!/^\d+-\d+\.png$/.test(name) || !(await lstat(join(dirname(index), name))).isFile()) return false
      }
    }
    return true
  } catch {
    return false
  }
}

// 仅在缓存未命中时加载 PDF.js 和 sharp，全部页面完成后再发布索引。
async function parsePDF(file: string) {
  const source = file === basename(file) ? resolve('raw', file) : resolve(file)
  const original = await lstat(source)
  if (dirname(source) !== resolve('raw') || !(await lstat('raw')).isDirectory() || !original.isFile()) {
    throw new Error('原始文件必须是 raw 目录中的普通文件')
  }
  const directory = pdfCachePath(source)
  const index = join(directory, 'index.json')
  await ensureDirectory('.cache')
  await ensureDirectory('.cache/pdf')
  await mkdir(directory, { recursive: true, mode: 0o700 })
  if (!(await lstat(directory)).isDirectory()) throw new Error('缓存路径无效')
  if (await cached(index, original.mtimeMs)) return index

  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const root = dirname(createRequire(import.meta.url).resolve('pdfjs-dist/package.json'))
  const task = getDocument({
    data: new Uint8Array(await readFile(source)), verbosity: 0,
    cMapUrl: join(root, 'cmaps') + sep, cMapPacked: true,
    standardFontDataUrl: join(root, 'standard_fonts') + sep,
    wasmUrl: join(root, 'wasm') + sep,
  })
  try {
    const doc = await task.promise
    const pages: Page[] = []
    for (let page = 1; page <= doc.numPages; page++) {
      const pdfPage = await doc.getPage(page)
      pages.push({ page, blocks: await readBlocks(pdfPage, directory) })
      pdfPage.cleanup()
    }
    await writeJson(index, pages, directory)
    return index
  } finally {
    await task.destroy()
  }
}

try {
  const { values } = parseArgs({ options: { raw: { type: 'string' } } })
  if (!values.raw) throw new Error('用法：node parse_pdf.mts --raw <文件名>')
  console.log(await parsePDF(values.raw))
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
