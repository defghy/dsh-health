import fs from 'node:fs'
import { lstat, readFile, readdir } from 'node:fs/promises'
import { join, posix } from 'node:path'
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

export async function readTreeEntry(dir: string, oid: string | null, path: string) {
  if (!oid) return
  try {
    const { tree } = await readTree({ fs, dir, oid, filepath: posix.dirname(path) })
    return tree.find(entry => entry.path === posix.basename(path))
  } catch (error) {
    if ((error as { code?: string }).code !== 'NotFoundError') throw error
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

export async function snapshotUsers(dir: string, base: string | null, outstanding: (Edits | undefined)[]) {
  const logical: Edits = Object.create(null)
  if (base) {
    await walk({
      fs, dir, trees: [TREE({ ref: base })],
      map: async (path, [entry]) => {
        if (path === '.') return
        if (path !== 'users' && !path.startsWith('users/')) return null
        if (await entry.type() === 'tree') return
        logical[path] = { type: await entry.type() as TreeEntry['type'], oid: await entry.oid(),
          mode: (await entry.mode()).toString(8).padStart(6, '0') }
      },
    })
  }

  for (const batch of outstanding) {
    for (const [path, edit] of Object.entries(batch ?? {})) {
      if (path !== 'users' && !path.startsWith('users/')) continue
      if (edit) logical[path] = edit
      else {
        delete logical[path]
        for (const child of Object.keys(logical)) {
          if (child.startsWith(`${path}/`)) delete logical[child]
        }
      }
    }
  }

  const edits: Edits = Object.create(null)
  const files = await usersFiles(dir)
  for (const path of new Set([...Object.keys(logical), ...files])) {
    const current = files.has(path) ? await readWorkingFile(dir, path) : null
    const saved = logical[path] ?? null
    if (current?.oid !== saved?.oid || current?.mode !== saved?.mode) edits[path] = current
  }
  return edits
}

async function usersFiles(dir: string) {
  const files = new Set<string>()
  const root = join(dir, 'users')
  try {
    if (!(await lstat(root)).isDirectory()) throw new SyncConflict('Expected a users directory')
  } catch (error) {
    if (isMissing(error)) return files
    throw error
  }

  async function visit(path: string) {
    for (const name of await readdir(join(dir, path))) {
      const child = `${path}/${name}`
      const entry = await lstat(join(dir, child))
      if (entry.isDirectory()) {
        if (name.toLowerCase() === '.git') throw new SyncConflict('Unexpected Git directory in users')
        await visit(child)
      } else if (entry.isFile()) files.add(child)
      else throw new SyncConflict('Expected a regular file in users')
    }
  }
  await visit('users')
  return files
}
