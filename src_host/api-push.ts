import { onInitCtx } from './global'
import { SYNC_STATUS_EVENT, type PushEvents } from './types'

const clients = new Set<ReadableStreamDefaultController<Uint8Array>>()
const encoder = new TextEncoder()
const latest: PushEvents = { [SYNC_STATUS_EVENT]: { status: 'idle' } }

function send(client: ReadableStreamDefaultController<Uint8Array>, frame: Uint8Array) {
  try {
    client.enqueue(frame)
  } catch {
    clients.delete(client)
  }
}

function encode<K extends keyof PushEvents>(event: K, data: PushEvents[K]) {
  return encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
}

export function pushClient<K extends keyof PushEvents>(event: K, data: PushEvents[K]) {
  latest[event] = data
  if (!clients.size) return
  const frame = encode(event, data)
  for (const client of clients) send(client, frame)
}

// 新连接先接收当前状态，后续只推送变化。
async function connect(request: Request) {
  let client: ReadableStreamDefaultController<Uint8Array>
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      client = controller
      clients.add(client)
      request.signal.addEventListener('abort', () => {
        if (clients.delete(client)) client.close()
      }, { once: true })
      for (const event of Object.keys(latest) as (keyof PushEvents)[]) {
        send(client, encode(event, latest[event]))
      }
    },
    cancel() {
      clients.delete(client)
    },
  })
  return new Response(stream, {
    headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' },
  })
}

onInitCtx(ctx => {
  ctx.effect(() => {
    const unregister = ctx.connection.fetch.register({
      path: '/api/dsh-health/client/push',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: connect,
    })
    return () => {
      unregister()
      for (const client of clients) client.close()
      clients.clear()
      latest[SYNC_STATUS_EVENT] = { status: 'idle' }
    }
  }, 'health: client push')
})
