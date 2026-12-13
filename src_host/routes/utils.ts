export async function parseActionRequest<T>(request: Request): Promise<T | null> {
  const action = new URL(request.url).searchParams.get('action')
  if (!action) return null

  const body = request.body ? await request.json().catch(() => null) : {}
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null

  return { ...body, action }
}
