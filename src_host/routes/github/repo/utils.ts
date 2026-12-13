export function matchesRepositoryName(fullName: string, requestedName: unknown) {
  return typeof requestedName === 'string' && requestedName.toLowerCase() === fullName.toLowerCase()
}
