import type { Stats } from 'node:fs'
import { lstat, readFile, rm, unlink } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { ReportType, type FileReport } from '../../../../types/health.ts'
import { ensureDirectory, ensurePatientDirectory, readJsonL, resolvePatient, statIfExists, writeJson, writeJsonL } from '../../common/scripts/files.mts'
import { archiveFile, compressImage, pdfCachePath, type CropBox } from './utils.mts'

type ArchivedReport = FileReport & { rawFile: string }
type RawEntry = { state: string, reason?: string, exifCreateDate?: string }

const reportTypes = Object.values(ReportType).filter(type => type !== ReportType.self && type !== ReportType.diet)

function resolveRawFile(file: string, rawDirectory: string) {
  return file === basename(file) ? resolve(rawDirectory, file) : resolve(file)
}

/** 检查既有归档，计算重跑时仍需补写的报告。 */
async function prepareArchive(
  source: string, original: Stats | undefined, file: string, patientKey: string,
  reportsByType: Map<ReportType, ArchivedReport[]>, crop?: CropBox,
) {
  const patientDirectory = await ensurePatientDirectory(patientKey)
  const archiveDirectory = join(patientDirectory, 'raw')
  await ensureDirectory(archiveDirectory)

  const destination = join(archiveDirectory, basename(source))
  const archived = await statIfExists(destination)
  if (!original && !archived?.isFile()) throw new Error(`找不到原始文件：${source}`)
  const sameFile = archived?.dev === original?.dev && archived?.ino === original?.ino
  const compressed = original && !sameFile ? await compressImage(source, original.size, crop) : undefined
  if (original && archived && !sameFile) {
    // 压缩归档与原件的 inode 不同，中断重试时核对压缩后的内容。
    if (!archived.isFile() || !compressed || !compressed.equals(await readFile(destination))) {
      throw new Error(`同名文件已归档：${destination}`)
    }
  }

  const updates = []
  for (const [type, incoming] of reportsByType) {
    const reportPath = join(patientDirectory, `${type}.json`)
    const reports = await readJsonL<ArchivedReport>(reportPath)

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

async function readRawFiles(indexPath: string): Promise<Record<string, RawEntry>> {
  const stat = await statIfExists(indexPath)
  if (!stat) return {}
  if (!stat.isFile()) throw new Error('rawfiles.json 必须是普通文件')
  const index = JSON.parse(await readFile(indexPath, 'utf8'))
  if (!index || typeof index !== 'object' || Array.isArray(index)) throw new Error('rawfiles.json 必须包含对象')
  return index
}

/** 在索引落盘后移除原件，移除失败时恢复原状态。 */
async function publishResult(source: string, original: Stats | undefined, result: RawEntry) {
  const indexPath = resolve('rawfiles.json')
  const index = await readRawFiles(indexPath)
  const file = basename(source)
  const previous = Object.hasOwn(index, file) ? index[file] : undefined
  if (result.state === 'failed' && (previous?.state === 'succeeded' || (!original && previous?.state !== 'failed'))) {
    throw new Error(`无法将文件标记为失败：${file}`)
  }

  const scratch = dirname(source)
  await writeJson(indexPath, { ...index, [file]: { ...previous, ...result } }, scratch)
  if (!original) return
  try {
    await unlink(source)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return
    await writeJson(indexPath, index, scratch)
    throw error
  }
}

/** 写入患者的报告，同一份原件重跑时只补写缺少的条目。 */
async function archiveReports(
  source: string, original: Stats | undefined, reports: FileReport[], crop: CropBox | undefined,
  patientKey: string, patientName: string,
) {
  const name = basename(source)
  const index = await readRawFiles(resolve('rawfiles.json'))
  const date = index[name]?.exifCreateDate?.slice(0, 10)
  if (date) {
    for (const report of reports) {
      if (!report.date?.trim()) report.date = date
    }
  }
  const entries = reports.map(report => ({ ...report, patientKey, patientName, rawFile: name }))
  const reportsByType = Map.groupBy(entries, report => report.type)
  const { destination, archived, updates, compressed } = await prepareArchive(source, original, name, patientKey, reportsByType, crop)
  if (!archived) await archiveFile(source, destination, compressed)
  const scratch = dirname(source)
  for (const { reportPath, reports } of updates) await writeJsonL(reportPath, reports, scratch)
}

/** 按单份原件归档报告或记录失败，并更新索引。 */
async function updateHealth() {
  const { values } = parseArgs({
    options: { crop: { type: 'string' }, raw: { type: 'string' }, reports: { type: 'string' }, reason: { type: 'string' },
      'curr-patient-key': { type: 'string' }, 'curr-patient-name': { type: 'string' },
      'patient-key': { type: 'string' }, 'patient-name': { type: 'string' } },
  })
  const { raw: file, reports: reportsJson } = values
  const fallbackKey = values['curr-patient-key'] ?? values['patient-key']
  const fallbackName = values['curr-patient-name'] ?? values['patient-name']
  if (!file || !reportsJson) {
    throw new Error('用法：node update_health.mts --raw <file> --reports <FileReport[]> --curr-patient-key <key> --curr-patient-name <name> [--crop <JSON>] [--reason <原因>]')
  }
  const crop: CropBox | undefined = values.crop === undefined ? undefined : JSON.parse(values.crop)
  const reports: FileReport[] = JSON.parse(reportsJson)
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

  await archiveReports(source, original, reports, crop, ...patient)
  await publishResult(source, original, { state: 'succeeded' })

  // 归档已提交，清理缓存失败不应让 Agent 重复归档。
  const cache = /\.pdf$/i.test(source) ? 'pdf' : /\.(xlsx?|ods|csv|tsv)$/i.test(source) ? 'xlsx' : undefined
  if (cache) {
    try {
      if ((await statIfExists('.cache'))?.isDirectory() && (await statIfExists(join('.cache', cache)))?.isDirectory()) {
        if (cache === 'pdf') await rm(pdfCachePath(source), { recursive: true, force: true })
        else await rm(join('.cache', cache, basename(source) + '.json'), { force: true })
      }
    } catch (error) {
      console.warn('原件缓存清理失败', error)
    }
  }
}

updateHealth().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
