import { randomUUID } from 'node:crypto'
import { link, lstat, mkdir, rename, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, join } from 'node:path'

export type CropBox = { left: number, top: number, right: number, bottom: number }

export async function statIfExists(path: string) {
  try {
    return await lstat(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}

export async function ensureDirectory(path: string) {
  await mkdir(path, { recursive: true })
  if (!(await lstat(path)).isDirectory()) throw new Error(`不是目录：${path}`)
}

/** 按转正后的图片尺寸向外取整，坐标无效时跳过裁剪。 */
function cropRegion(crop: CropBox | undefined, { width, height }: { width: number, height: number }) {
  if (!crop) return
  const { left, top, right, bottom } = crop
  if (![left, top, right, bottom].every(value => Number.isFinite(value) && value >= 0 && value <= 1)
      || left >= right || top >= bottom) return
  const x = Math.floor(left * width)
  const y = Math.floor(top * height)
  return { left: x, top: y, width: Math.ceil(right * width) - x, height: Math.ceil(bottom * height) - y }
}

/** 先按显示方向裁剪，再缩放压缩。未指定裁剪时仅处理 JPEG。 */
export async function compressImage(source: string, size: number, crop?: CropBox): Promise<Buffer | undefined> {
  const jpeg = /\.jpe?g$/i.test(source)
  if (!jpeg && !(crop && /\.(png|webp)$/i.test(source))) return
  try {
    const { default: sharp } = await import('sharp')
    sharp.concurrency(1)
    sharp.cache(false)
    const image = sharp(source)
    const metadata = await image.metadata()
    if (metadata.format !== (jpeg ? 'jpeg' : extname(source).slice(1).toLowerCase()) || (metadata.pages ?? 1) > 1) return
    const region = cropRegion(crop, metadata.autoOrient)
    if (!jpeg && !region) return
    image.autoOrient()
    if (region) image.extract(region)
    if (!jpeg) return await image.toBuffer()
    const compressed = await image
      .resize(2048, 2048, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer()
    if (region || compressed.length < size) return compressed
  } catch (error) {
    console.warn('图片处理失败，保留原件', error instanceof Error ? error.message : error)
  }
}

/** 先在暂存目录写完整图片，再用硬链接发布，避免覆盖已有归档。 */
export async function archiveFile(source: string, destination: string, compressed?: Buffer) {
  if (!compressed) return link(source, destination)
  const temporary = join(dirname(source), `.update-health-${randomUUID()}.tmp`)
  try {
    await writeFile(temporary, compressed, { flag: 'wx', mode: 0o600 })
    await link(temporary, destination)
  } finally {
    await rm(temporary, { force: true })
  }
}

export async function writeJson(path: string, value: unknown, scratch: string) {
  return writeText(path, JSON.stringify(value, null, 2) + '\n', scratch)
}

export async function writeText(path: string, content: string, scratch: string) {
  const temporaryPath = join(scratch, `.update-health-${randomUUID()}.tmp`)
  try {
    await writeFile(temporaryPath, content, { flag: 'wx' })
    await rename(temporaryPath, path)
  } finally {
    await rm(temporaryPath, { force: true })
  }
}

export function pdfCachePath(source: string) {
  const name = basename(source, extname(source))
  if (!name || name === '.' || name === '..') throw new Error('PDF 缓存目录名无效')
  return join('.cache', 'pdf', name)
}
