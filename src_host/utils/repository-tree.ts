import fs from 'node:fs'
import { lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { readTree, resolveRef, walk, STAGE, TREE, writeBlob, writeTree } from 'isomorphic-git'
import type { TreeEntry } from 'isomorphic-git'
import { isMissing } from './paths'

export type Edits = Record<string, Omit<TreeEntry, 'path'> | null>

export class SyncConflict extends Error {}

export async function readBranch(dir: string, branch: string) {
  try {
    return await resolveRef({ fs, dir, ref: `refs/heads/${branch}` })
  } catch (error) {
    if ((error as { code?: string }).code === 'NotFoundError') return null
    throw error
  }
}

export async function readWorkingFile(dir: string, path: string): Promise<Edits[string]> {
  const segments = path.split('/')
  if (segments.some(segment => !segment || segment === '.' || segment === '..' || segment.toLowerCase() === '.git' || segment.includes('\\'))) {
    throw new SyncConflict('Invalid repository path')
  }

  let file = dir
  try {
    for (const segment of segments.slice(0, -1)) {
      file = join(file, segment)
      if (!(await lstat(file)).isDirectory()) throw new SyncConflict('Invalid parent directory')
    }
    file = join(file, segments.at(-1))
    const info = await lstat(file)
    if (!info.isFile()) throw new SyncConflict('Expected a regular file')
    const oid = await writeBlob({ fs, dir, blob: await readFile(file) })
    return { oid, type: 'blob', mode: info.mode & 0o100 ? '100755' : '100644' }
  } catch (error) {
    if (isMissing(error)) return null
    throw error
  }
}

// Apply only recorded paths to the previous tree, without reading or changing the user's index.
export async function editTree(dir: string, oid: string | null, edits: Edits): Promise<string> {
  const emptyTree = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
  const tree = oid ? (await readTree({ fs, dir, oid })).tree : []
  const entries = new Map(tree.map(entry => [entry.path, entry]))
  const children = new Map<string, Edits>()
  for (const [path, entry] of Object.entries(edits)) {
    const separator = path.indexOf('/')
    if (separator < 0) {
      if (entry) entries.set(path, { ...entry, path })
      else entries.delete(path)
      continue
    }
    const name = path.slice(0, separator)
    if (!children.has(name)) children.set(name, {})
    children.get(name)[path.slice(separator + 1)] = entry
  }
  for (const [path, nestedEdits] of children) {
    const previous = entries.get(path)
    if (previous && previous.type !== 'tree') throw new SyncConflict('Git path is not a tree')
    const oid = await editTree(dir, previous?.oid ?? null, nestedEdits)
    if (oid === emptyTree && previous?.oid !== emptyTree) entries.delete(path)
    else entries.set(path, { path, oid, type: 'tree', mode: '040000' })
  }
  return writeTree({ fs, dir, tree: [...entries.values()] })
}

export async function compareIndex(dir: string, base: string | null, paths: string[], candidate?: string) {
  const trees = [STAGE(), ...(base ? [TREE({ ref: base })] : []), ...(candidate ? [TREE({ ref: candidate })] : [])]
  const matches = (path: string) => paths.some(scope => scope === path || path.startsWith(`${scope}/`))
  return await walk({
    fs, dir, trees,
    map: async (path, entries) => {
      if (path === '.') return
      if (!matches(path) && !paths.some(scope => scope.startsWith(`${path}/`))) return null
      if (!matches(path)) return
      const [stage, baseline, next] = [entries[0], base ? entries[1] : null, candidate ? entries.at(-1) : null]
      const identify = async (entry: typeof stage) => {
        if (!entry || await entry.type() === 'tree') return null
        return `${await entry.mode()}:${await entry.oid()}`
      }
      const [staged, original, updated] = await Promise.all([identify(stage), identify(baseline), identify(next)])
      if (staged === null && original === null && updated === null) return
      return { path, unchanged: staged === original, alreadyUpdated: staged === updated }
    },
  }) as { path: string; unchanged: boolean; alreadyUpdated: boolean }[]
}
