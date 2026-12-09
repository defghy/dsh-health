import { randomUUID } from 'node:crypto'
import { link, lstat, mkdir, readFile, rename, rm, rmdir, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout } from 'node:timers/promises'
import { isDeepStrictEqual, parseArgs } from 'node:util'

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

async function lockDirectory(path) {
  const deadline = Date.now() + 10_000
  for (;;) {
    try {
      await mkdir(path)
      return
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      if (Date.now() >= deadline) throw new Error(`等待归档锁超时：${path}`)
      await setTimeout(25)
    }
  }
}

function groupReports(file, reportsJson) {
  const reports = JSON.parse(reportsJson)
  if (!Array.isArray(reports) || !reports.length) throw new Error('--reports 必须是非空 JSON 数组')

  const { patientKey, patientName } = reports[0] ?? {}
  if (typeof patientKey !== 'string' || !pathSegment.test(patientKey)) {
    throw new Error('第 1 条报告的 patientKey 无效')
  }
  const patient = patientName === undefined ? { patientKey } : { patientKey, patientName }

  const reportsByType = new Map()
  for (const [index, report] of reports.entries()) {
    const { type } = report ?? {}
    if (typeof type !== 'string' || !pathSegment.test(type)) {
      throw new Error(`第 ${index + 1} 条报告的 type 无效`)
    }

    if (!reportsByType.has(type)) reportsByType.set(type, [])
    reportsByType.get(type).push({ ...report, ...patient, rawFile: file })
  }
  return { patientKey, reportsByType }
}

function resolveRawFile(file, rawDirectory) {
  return file === basename(file) ? resolve(rawDirectory, file) : resolve(file)
}

async function prepareArchive(source, original, file, patientKey, reportsByType) {
  const patientDirectory = resolve(patientKey)
  const archiveDirectory = join(patientDirectory, 'raw')
  await ensureDirectory(patientDirectory)
  await ensureDirectory(archiveDirectory)

  const destination = join(archiveDirectory, basename(source))
  const archived = await statIfExists(destination)
  if (!original && !archived?.isFile()) throw new Error(`找不到原始文件：${source}`)
  if (original && archived && (!archived.isFile() || archived.dev !== original.dev || archived.ino !== original.ino)) {
    throw new Error(`同名文件已归档：${destination}`)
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
  return { destination, archived, updates }
}

async function writeReports({ reportPath, reports }) {
  const temporaryPath = join(dirname(reportPath), `.update-health-${randomUUID()}.tmp`)
  try {
    await writeFile(temporaryPath, `${JSON.stringify(reports, null, 2)}\n`, { flag: 'wx' })
    await rename(temporaryPath, reportPath)
  } finally {
    await rm(temporaryPath, { force: true })
  }
}

async function updateHealth() {
  const { values: { raw: file, reports: reportsJson } } = parseArgs({
    options: { raw: { type: 'string' }, reports: { type: 'string' } },
  })
  if (!file || !reportsJson) {
    throw new Error('用法：node update_health.mjs --raw <file> --reports \'<HealthReport[]>\'')
  }
  const { patientKey, reportsByType } = groupReports(file, reportsJson)

  const rawDirectory = resolve('raw')
  const source = resolveRawFile(file, rawDirectory)
  if (dirname(source) !== rawDirectory) throw new Error('原始文件必须位于工作目录的 raw 目录中')
  if (!(await lstat(rawDirectory)).isDirectory()) throw new Error(`不是目录：${rawDirectory}`)

  const lock = join(rawDirectory, '.update-health.lock')
  await lockDirectory(lock)
  try {
    const original = await statIfExists(source)
    if (original && !original.isFile()) throw new Error(`找不到原始文件：${source}`)
    const { destination, archived, updates } = await prepareArchive(source, original, file, patientKey, reportsByType)
    if (!original) return

    // Keep the source available until the archive and all reports have been written.
    if (!archived) await link(source, destination)
    let written = false
    try {
      for (const update of updates) {
        await writeReports(update)
        written = true
      }
    } catch (error) {
      if (!archived && !written) await unlink(destination)
      throw error
    }
    await unlink(source)
  } finally {
    await rmdir(lock)
  }
}

updateHealth().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
