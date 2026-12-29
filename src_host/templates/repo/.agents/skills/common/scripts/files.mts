import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { JSONL } from '../../../../scripts/tools.mts'
import type { Patient } from '../../../../types/health.ts'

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

export async function readJsonL<T>(path: string): Promise<T[]> {
  const info = await statIfExists(path)
  if (!info) return []
  if (!info.isFile()) throw new Error(`不是普通文件：${path}`)
  const records = JSONL.parse(await readFile(path, 'utf8'))
  if (!Array.isArray(records)) throw new Error(`报告文件必须包含 JSON 数组：${path}`)
  return records
}

export function writeJsonL(path: string, records: readonly unknown[], scratch = dirname(path)) {
  return writeText(path, JSONL.stringify(records) + '\n', scratch)
}

const pathSegment = /^[a-z][a-z0-9_-]*$/

/** 按标识或姓名匹配患者档案，缺少患者信息时使用当前患者。 */
export async function resolvePatient(report: { patientKey?: string, patientName?: string }, fallbackKey?: string, fallbackName?: string): Promise<[string, string] | undefined> {
  const patients: Patient[] = JSON.parse(await readFile('user.json', 'utf8'))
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

export async function ensurePatientDirectory(patientKey: string) {
  if (typeof patientKey !== 'string' || !pathSegment.test(patientKey)) throw new Error('patientKey 无效')
  const users = resolve('users')
  await ensureDirectory(users)
  const directory = join(users, patientKey)
  await ensureDirectory(directory)
  return directory
}
