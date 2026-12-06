// Serialize binding changes, patient writes and sync snapshots. Network pushes run outside this queue.
let tail: Promise<unknown> = Promise.resolve()

export function withRepositoryLock<T>(operation: () => T | Promise<T>): Promise<T> {
  const result = tail.then(operation)
  tail = result.catch(() => undefined)
  return result
}
