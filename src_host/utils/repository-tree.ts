import fs from 'node:fs'
import { resolveRef } from 'isomorphic-git'

export class SyncConflict extends Error {}

export async function readBranch(dir: string, branch: string) {
  try {
    return await resolveRef({ fs, dir, ref: `refs/heads/${branch}` })
  } catch (error) {
    if ((error as { code?: string }).code === 'NotFoundError') return null
    throw error
  }
}
