import { randomUUID } from 'node:crypto'
import { link, lstat, mkdir, readFile, readdir, rename, rm, unlink, writeFile } from 'node:fs/promises'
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

function processExists(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    if (error.code === 'ESRCH') return false
    if (error.code === 'EPERM') return true
    throw error
  }
}

async function lockDirectory(directory) {
  await ensureDirectory(directory)
  const name = `${process.pid}-${randomUUID()}`
  const claim = join(directory, name)
  await mkdir(claim)
  async function contenders() {
    const entries = []
    for (const other of await readdir(directory)) {
      const match = /^(\d+)-[a-f0-9-]{36}$/.exec(other)
      if (!match || other === name) continue
      const path = join(directory, other)
      if (!processExists(Number(match[1]))) {
        await rm(path, { recursive: true, force: true })
        continue
      }
      const ticket = await readFile(join(path, 'ticket'), 'utf8').catch(error => {
        if (error.code === 'ENOENT') return ''
        throw error
      })
      if (ticket || await statIfExists(path)) entries.push({ name: other, ticket: Number(ticket) })
    }
    return entries
  }

  try {
    // Publish the choosing marker first. Other processes wait for it to receive a ticket,
    // and each process removes only its own claim or one owned by a dead process.
    const ticket = Math.max(0, ...(await contenders()).map(entry => entry.ticket)) + 1
    const temporary = join(claim, 'choosing')
    await writeFile(temporary, String(ticket), { flag: 'wx' })
    await rename(temporary, join(claim, 'ticket'))
    const deadline = Date.now() + 10_000
    while ((await contenders()).some(entry => !entry.ticket || entry.ticket < ticket
      || (entry.ticket === ticket && entry.name < name))) {
      if (Date.now() >= deadline) throw new Error('等待归档锁超时')
      await setTimeout(25)
    }
  } catch (error) {
    await rm(claim, { recursive: true, force: true })
    throw error
  }
  return { claim, unlock: () => rm(claim, { recursive: true, force: true }) }
}

async function resolvePatient(reports, fallbackKey, fallbackName) {
  const patients = JSON.parse(await readFile('user.json', 'utf8'))
  if (!Array.isArray(patients)) throw new Error('user.json 必须包含患者数组')
  const resolved = new Map()
  for (const report of reports) {
    const key = report?.patientKey
    const name = typeof report?.patientName === 'string' ? report.patientName.trim() : ''
    if (!key && !name) continue
    const matches = patients.filter(patient => (!key || patient.key === key) && (!name || patient.name.trim() === name))
    if (matches.length !== 1) throw new Error('无法将报告患者唯一匹配到 user.json')
    resolved.set(matches[0].key, matches[0].name)
  }
  if (resolved.size > 1) throw new Error('同一份原件含有不同患者的报告')
  if (resolved.size) return resolved.entries().next().value
  const fallback = patients.find(patient => patient.key === fallbackKey)
  if (!fallback || !fallbackName?.trim()) throw new Error('找不到当前患者')
  return [fallback.key, fallbackName]
}

async function groupReports(file, reportsJson, fallbackKey, fallbackName) {
  const reports = JSON.parse(reportsJson)
  if (!Array.isArray(reports) || !reports.length) throw new Error('--reports 必须是非空 JSON 数组')

  const [patientKey, patientName] = await resolvePatient(reports, fallbackKey, fallbackName)
  if (typeof patientKey !== 'string' || !pathSegment.test(patientKey)) throw new Error('patientKey 无效')

  const reportsByType = new Map()
  for (const [index, report] of reports.entries()) {
    const { type } = report ?? {}
    if (!['lab', 'exam', 'record', 'prescription'].includes(type)) {
      throw new Error(`第 ${index + 1} 条报告的 type 无效`)
    }

    if (!reportsByType.has(type)) reportsByType.set(type, [])
    reportsByType.get(type).push({ ...report, patientKey, patientName, rawFile: basename(file) })
  }
  return { patientKey, reportsByType }
}

function resolveRawFile(file, rawDirectory) {
  return file === basename(file) ? resolve(rawDirectory, file) : resolve(file)
}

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

async function writeReports({ reportPath, reports }, scratch) {
  const temporaryPath = join(scratch, `.update-health-${randomUUID()}.tmp`)
  try {
    await writeFile(temporaryPath, `${JSON.stringify(reports, null, 2)}\n`, { flag: 'wx' })
    await rename(temporaryPath, reportPath)
  } finally {
    await rm(temporaryPath, { force: true })
  }
}

async function updateHealth() {
  const { values: { raw: file, reports: reportsJson, 'patient-key': fallbackKey, 'patient-name': fallbackName } } = parseArgs({
    options: { raw: { type: 'string' }, reports: { type: 'string' },
      'patient-key': { type: 'string' }, 'patient-name': { type: 'string' } },
  })
  if (!file || !reportsJson) {
    throw new Error('用法：node update_health.mjs --raw <file> --reports <HealthReport[]> --patient-key <key> --patient-name <name>')
  }
  const { patientKey, reportsByType } = await groupReports(file, reportsJson, fallbackKey, fallbackName)

  const rawDirectory = resolve('raw')
  const source = resolveRawFile(file, rawDirectory)
  if (dirname(source) !== rawDirectory) throw new Error('原始文件必须位于工作目录的 raw 目录中')
  if (!(await lstat(rawDirectory)).isDirectory()) throw new Error(`不是目录：${rawDirectory}`)

  const scratch = join(rawDirectory, '.update-health-locks')
  const { claim, unlock } = await lockDirectory(scratch)
  try {
    const original = await statIfExists(source)
    if (original && !original.isFile()) throw new Error(`找不到原始文件：${source}`)
    const { destination, archived, updates } = await prepareArchive(source, original, file, patientKey, reportsByType)
    if (!original) return

    // Keep the original available until every report is saved. A resumed invocation
    // recognizes the existing archive link and writes only missing report entries.
    if (!archived) await link(source, destination)
    for (const update of updates) await writeReports(update, claim)
    await unlink(source)
  } finally {
    await unlock()
  }
}

updateHealth().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
