import { admitLiveSocket } from '../src/lib/live/gate'
import { LIVE_USER_HEADER } from '../src/lib/live/protocol'
import { readLiveConfig } from '../src/lib/live/worker-config'

let reportedUnconfigured = false

/**
 * Admit a socket through the gate (ADR-091), then hand it to its
 * organisation's room. Kept apart from the entry so it can be exercised in
 * workerd without loading the whole Next handler.
 */
export async function openLiveSocket(request: Request, env: Env): Promise<Response> {
  const config = readLiveConfig(env, request.url)
  if (!config) {
    if (!reportedUnconfigured) {
      reportedUnconfigured = true
      console.error('[live] TOKEN_ENCRYPTION_KEY is missing or malformed on this Worker; live sockets are refused')
    }
    return new Response('live statuses are unavailable', { status: 503 })
  }
  const admission = await admitLiveSocket(request, config)
  if (!admission.ok) return new Response(admission.reason, { status: admission.status })

  const headers = new Headers(request.headers)
  headers.set(LIVE_USER_HEADER, admission.userId)
  const room = env.LIVE_ROOM.get(env.LIVE_ROOM.idFromName(admission.orgId))
  return room.fetch(new Request(request.url, { method: 'GET', headers }))
}
