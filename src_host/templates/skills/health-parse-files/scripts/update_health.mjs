import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
import { link, lstat, mkdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { ReportType } from '../../../types/health.ts'

const reportTypes = Object.values(ReportType)
const pathSegment = /^[a-z][a-z0-9_-]*$/

async function statIfExists(path) {
  try {
    return await lstat(path)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

async function ensureDirectory(path) {
  await mkdir(path, { recursive: true })
  if (!(await lstat(path)).isDirectory()) throw new Error(`不是目录：${path}`)
}

/** 用首条报告匹配患者档案，缺少患者信息时使用当前患者。 */
async function resolvePatient(report, fallbackKey, fallbackName) {
  const patients = JSON.parse(await readFile('user.json', 'utf8'))
  if (!Array.isArray(patients)) throw new Error('user.json 必须包含患者数组')
  const key = report.patientKey
  const name = typeof report.patientName === 'string' ? report.patientName.trim() : ''
  if (key || name) {
    const matches = patients.filter(patient => (!key || patient.key === key) && (!name || patient.name.trim() === name))
    if (matches.length !== 1) return
    return [matches[0].key, matches[0].name]
  }
  if (!fallbackKey || !fallbackName?.trim()) throw new Error('缺少当前患者信息')
  if (patients.some(patient => patient.key === fallbackKey)) return [fallbackKey, fallbackName]
}

function groupReports(file, reports, patientKey, patientName) {
  if (typeof patientKey !== 'string' || !pathSegment.test(patientKey)) throw new Error('patientKey 无效')

  const reportsByType = new Map()
  for (const report of reports) {
    if (!reportsByType.has(report.type)) reportsByType.set(report.type, [])
    reportsByType.get(report.type).push({ ...report, patientKey, patientName, rawFile: file })
  }
  return reportsByType
}

function resolveRawFile(file, rawDirectory) {
  return file === basename(file) ? resolve(rawDirectory, file) : resolve(file)
}

/** 仅压缩 JPEG，解码失败或体积未减小时沿用原件。 */
async function compressJpeg(source, size) {
  if (!/\.jpe?g$/i.test(source)) return
  try {
    const url = await readFile('.git/dsh-health/host.url', 'utf8').catch(() => import.meta.url)
    const sharp = createRequire(url)('sharp')
    sharp.concurrency(1)
    sharp.cache(false)
    const image = sharp(source)
    if ((await image.metadata()).format !== 'jpeg') return
    const compressed = await image.rotate()
      .resize(2048, 2048, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 85 })
      .toBuffer()
    if (compressed.length < size) return compressed
  } catch (error) {
    console.warn('JPEG 压缩失败，保留原件', error.message)
  }
}

/** 先在暂存目录写完整图片，再用硬链接发布，避免覆盖已有归档。 */
async function archiveFile(source, destination, compressed) {
  if (!compressed) return link(source, destination)
  const temporary = join(dirname(source), `.update-health-${randomUUID()}.tmp`)
  try {
    await writeFile(temporary, compressed, { flag: 'wx', mode: 0o600 })
    await link(temporary, destination)
  } finally {
    await rm(temporary, { force: true })
  }
}

/** 检查既有归档，计算重跑时仍需补写的报告。 */
async function prepareArchive(source, original, file, patientKey, reportsByType) {
  const users = resolve('users')
  await ensureDirectory(users)
  const patientDirectory = join(users, patientKey)
  const archiveDirectory = join(patientDirectory, 'raw')
  await ensureDirectory(patientDirectory)
  await ensureDirectory(archiveDirectory)

  const destination = join(archiveDirectory, basename(source))
  const archived = await statIfExists(destination)
  if (!original && !archived?.isFile()) throw new Error(`找不到原始文件：${source}`)
  const sameFile = archived?.dev === original?.dev && archived?.ino === original?.ino
  const compressed = original && !sameFile ? await compressJpeg(source, original.size) : undefined
  if (original && archived && !sameFile) {
    // 压缩归档与原件的 inode 不同，中断重试时核对压缩后的内容。
    if (!archived.isFile() || !compressed || !compressed.equals(await readFile(destination))) {
      throw new Error(`同名文件已归档：${destination}`)
    }
  }

  const updates = []
  for (const [type, incoming] of reportsByType) {
    const reportPath = join(patientDirectory, `${type}.json`)
    const reportInfo = await statIfExists(reportPath)
    if (reportInfo && !reportInfo.isFile()) throw new Error(`不是普通文件：${reportPath}`)
    const reports = reportInfo ? JSON.parse(await readFile(reportPath, 'utf8')) : []
    if (!Array.isArray(reports)) throw new Error(`报告文件必须包含 JSON 数组：${reportPath}`)

    let missing = incoming
    if (archived) {
      const recorded = reports.filter(entry =>
        typeof entry?.rawFile === 'string' && resolveRawFile(entry.rawFile, dirname(source)) === source,
      ).map(entry => ({ ...entry, rawFile: file }))
      missing = incoming.filter(report => {
        const index = recorded.findIndex(entry => isDeepStrictEqual(entry, report))
        if (index === -1) return true
        recorded.splice(index, 1)
        return false
      })
    }
    if (missing.length) updates.push({ reportPath, reports: reports.concat(missing) })
  }

  if (!original && updates.length) throw new Error(`找不到原始文件：${source}`)
  return { destination, archived, updates, compressed }
}

async function writeJson(path, value, scratch) {
  const temporaryPath = join(scratch, `.update-health-${randomUUID()}.tmp`)
  try {
    await writeFile(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' })
    await rename(temporaryPath, path)
  } finally {
    await rm(temporaryPath, { force: true })
  }
}

async function readRawFiles(indexPath) {
  const stat = await statIfExists(indexPath)
  if (!stat) return {}
  if (!stat.isFile()) throw new Error('rawfiles.json 必须是普通文件')
  const index = JSON.parse(await readFile(indexPath, 'utf8'))
  if (!index || typeof index !== 'object' || Array.isArray(index)) throw new Error('rawfiles.json 必须包含对象')
  return index
}

/** 在索引落盘后移除原件，移除失败时恢复原状态。 */
async function publishResult(source, original, result) {
  const indexPath = resolve('rawfiles.json')
  const index = await readRawFiles(indexPath)
  const file = basename(source)
  const previous = Object.hasOwn(index, file) ? index[file] : {}
  if (result.state === 'failed' && (previous?.state === 'succeeded' || (!original && previous?.state !== 'failed'))) {
    throw new Error(`无法将文件标记为失败：${file}`)
  }

  const scratch = dirname(source)
  await writeJson(indexPath, { ...index, [file]: { ...previous, ...result } }, scratch)
  if (!original) return
  try {
    await unlink(source)
  } catch (error) {
    if (error.code === 'ENOENT') return
    await writeJson(indexPath, index, scratch)
    throw error
  }
}

/** 写入患者的报告，同一份原件重跑时只补写缺少的条目。 */
async function archiveReports(source, original, reports, patientKey, patientName) {
  const name = basename(source)
  const index = await readRawFiles(resolve('rawfiles.json'))
  const date = index[name]?.exifCreateDate?.slice(0, 10)
  if (date) {
    for (const report of reports) {
      if (!report.date?.trim()) report.date = date
    }
  }
  const reportsByType = groupReports(name, reports, patientKey, patientName)
  const { destination, archived, updates, compressed } = await prepareArchive(source, original, name, patientKey, reportsByType)
  if (!archived) await archiveFile(source, destination, compressed)
  const scratch = dirname(source)
  for (const { reportPath, reports } of updates) await writeJson(reportPath, reports, scratch)
}

/** 按单份原件归档报告或记录失败，并更新索引。 */
async function updateHealth() {
  const { values } = parseArgs({
    options: { raw: { type: 'string' }, reports: { type: 'string' }, reason: { type: 'string' },
      'curr-patient-key': { type: 'string' }, 'curr-patient-name': { type: 'string' },
      'patient-key': { type: 'string' }, 'patient-name': { type: 'string' } },
  })
  const { raw: file, reports: reportsJson } = values
  const fallbackKey = values['curr-patient-key'] ?? values['patient-key']
  const fallbackName = values['curr-patient-name'] ?? values['patient-name']
  if (!file || !reportsJson) {
    throw new Error('用法：node update_health.mjs --raw <file> --reports <HealthReport[]> --curr-patient-key <key> --curr-patient-name <name> [--reason <原因>]')
  }
  const reports = JSON.parse(reportsJson)
  if (!Array.isArray(reports)) throw new Error('--reports 必须是 JSON 数组')
  const reason = values.reason?.trim()
  if (!reports.length && !reason) throw new Error('报告为空时必须提供 --reason')
  for (const [index, report] of reports.entries()) {
    if (!reportTypes.includes(report?.type)) {
      throw new Error(`第 ${index + 1} 条报告的 type 无效`)
    }
  }

  const rawDirectory = resolve('raw')
  const source = resolveRawFile(file, rawDirectory)
  if (dirname(source) !== rawDirectory) throw new Error('原始文件必须位于工作目录的 raw 目录中')
  if (!(await lstat(rawDirectory)).isDirectory()) throw new Error(`不是目录：${rawDirectory}`)

  const original = await statIfExists(source)
  if (original && !original.isFile()) throw new Error(`不是普通文件：${source}`)
  const patient = reports.length ? await resolvePatient(reports[0], fallbackKey, fallbackName) : undefined
  if (!patient) {
    await publishResult(source, original, { state: 'failed', reason: reports.length ? '患者不匹配' : reason })
    return
  }

  await archiveReports(source, original, reports, ...patient)
  await publishResult(source, original, { state: 'succeeded' })
}

updateHealth().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
