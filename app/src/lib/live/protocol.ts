/**
 * The live connection's vocabulary (ADR-091), shared by the Worker that hosts
 * the rooms, the server code that publishes into them and the page that
 * listens. Framework-free and client-safe: no zod, no `server-only`, no Next,
 * and only relative imports, because the Worker's own entry bundles it too.
 */

/** Where a page opens its socket; the Worker's entry answers it, before Next. */
export const LIVE_SOCKET_PATH = '/api/live/socket'

/** Where a page asks for the ticket that opens it: a Next route, behind the session. */
export const LIVE_TICKET_PATH = '/api/live/ticket'

/** The keepalive. The runtime answers it without waking the room. */
export const LIVE_PING = 'ping'
export const LIVE_PONG = 'pong'

/** Set by the Worker, once the ticket is verified, on the request it hands a room. */
export const LIVE_USER_HEADER = 'x-uwu-live-user'

/** What changed. A page re-reads its state when it hears one of these. */
export const LIVE_TOPICS = ['connections', 'installs', 'runs', 'servers'] as const
export type LiveTopic = (typeof LIVE_TOPICS)[number]

/**
 * One event: what changed, and when what it reports happened. It carries no
 * data: the page re-reads through the same gate as any page load, so a socket
 * can never show more than the page already may.
 */
export type LiveEvent = { topic: LiveTopic; at: string }

/* a Set, not an object: `'toString' in {}` is true (ISSUES BUG-6) */
const TOPICS: ReadonlySet<string> = new Set(LIVE_TOPICS)

const isLiveTopic = (value: unknown): value is LiveTopic => typeof value === 'string' && TOPICS.has(value)

/** An event from the wire, or null for anything else, the keepalive's answer included. */
export function parseLiveEvent(data: unknown): LiveEvent | null {
  if (typeof data !== 'string') return null
  let value: unknown
  try {
    value = JSON.parse(data)
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null) return null
  const topic: unknown = Reflect.get(value, 'topic')
  const at: unknown = Reflect.get(value, 'at')
  if (!isLiveTopic(topic) || typeof at !== 'string' || !Number.isFinite(Date.parse(at))) return null
  return { topic, at }
}
