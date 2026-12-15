import { execFileSync } from 'node:child_process'

export const gitIdentity = { ...process.env, GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' }

export function git(dir, ...args) {
  return execFileSync('git', ['-C', dir, ...args], { env: gitIdentity, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}
