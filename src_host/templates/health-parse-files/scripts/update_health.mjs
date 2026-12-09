import { randomUUID } from 'node:crypto'
import { link, lstat, mkdir, readFile, rename, rm, rmdir, unlink, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout } from 'node:timers/promises'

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

async function updateHealth(file, fileJson) {
  if (!file || !fileJson) throw new Error('用法：node update_health.js <file> <fileJson>')
  const report = JSON.parse(fileJson)
  const { patientKey, type } = report ?? {}
  if (typeof patientKey !== 'string' || !pathSegment.test(patientKey)) throw new Error('无效的 patientKey')
  if (typeof type !== 'string' || !pathSegment.test(type)) throw new Error('无效的 type')

  const rawDirectory = resolve('raw')
  const source = file === basename(file) ? resolve(rawDirectory, file) : resolve(file)
  if (dirname(source) !== rawDirectory) throw new Error('原始文件必须位于工作目录的 raw 目录中')
  if (!(await lstat(rawDirectory)).isDirectory()) throw new Error(`不是目录：${rawDirectory}`)

  const lock = join(rawDirectory, '.update-health.lock')
  await lockDirectory(lock)
  try {
    const patientDirectory = resolve(patientKey)
    const archiveDirectory = join(patientDirectory, 'raw')
    await ensureDirectory(patientDirectory)
    await ensureDirectory(archiveDirectory)

    const reportPath = join(patientDirectory, `${type}.json`)
    const reportInfo = await statIfExists(reportPath)
    if (reportInfo && !reportInfo.isFile()) throw new Error(`不是普通文件：${reportPath}`)
    const reports = reportInfo ? JSON.parse(await readFile(reportPath, 'utf8')) : []
    if (!Array.isArray(reports)) throw new Error(`报告文件必须包含 JSON 数组：${reportPath}`)

    const destination = join(archiveDirectory, basename(source))
    const [original, archived] = await Promise.all([statIfExists(source), statIfExists(destination)])
    const recorded = reports.some(entry => entry?.rawFile === file)
    if (!original && archived?.isFile() && recorded) return
    if (!original?.isFile()) throw new Error(`找不到原始文件：${source}`)
    if (archived && (!archived.isFile() || archived.dev !== original.dev || archived.ino !== original.ino)) {
      throw new Error(`同名文件已归档：${destination}`)
    }

    // Keep the source available until the archive and report have both been written.
    if (!archived) await link(source, destination)
    if (!archived || !recorded) {
      const temporaryPath = join(patientDirectory, `.update-health-${randomUUID()}.tmp`)
      try {
        reports.push({ ...report, rawFile: file })
        await writeFile(temporaryPath, `${JSON.stringify(reports, null, 2)}\n`, { flag: 'wx' })
        await rename(temporaryPath, reportPath)
      } catch (error) {
        if (!archived) await unlink(destination)
        throw error
      } finally {
        await rm(temporaryPath, { force: true })
      }
    }
    await unlink(source)
  } finally {
    await rmdir(lock)
  }
}

updateHealth(...process.argv.slice(2)).catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
