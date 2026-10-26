import { LIVE_PING, LIVE_TICKET_PATH, parseLiveEvent, type LiveEvent } from './protocol'

/**
 * The page's side of a live connection (ADR-091 rule 4), framework-free so it
 * can be tested without a browser: `components/live/LiveUpdates.tsx` gives it
 * the browser's `fetch`, `WebSocket` and timers.
 */

/** The keepalive's period; the runtime answers it without waking the room. */
export const KEEPALIVE_MS = 30_000
const RETRY_BASE_MS = 1_000
const RETRY_CAP_MS = 30_000
const RETRY_FLOOR_MS = 250

/**
 * How long to wait before attempt `attempt` (0 for the first retry): a random
 * share of a doubling ceiling ("full jitter"), so pages that dropped together,
 * as Cloudflare drops them in bursts, do not all come back in the same second.
 */
export function retryDelay(attempt: number, random: () => number = Math.random): number {
  const ceiling = Math.min(RETRY_CAP_MS, RETRY_BASE_MS * 2 ** attempt)
  return Math.max(RETRY_FLOOR_MS, Math.round(ceiling * random()))
}

/** The part of a browser `WebSocket` this uses. */
export type LiveSocket = {
  send(data: string): void
  close(code?: number, reason?: string): void
  onopen: (() => void) | null
  onmessage: ((message: { data: unknown }) => void) | null
  onclose: (() => void) | null
  onerror: (() => void) | null
}

export type LiveClientDeps = {
  /** the page's own address; the socket opens on the same host */
  pageUrl: string
  orgId: string
  fetchTicket(url: string): Promise<{ status: number; body: unknown }>
  openSocket(url: string): LiveSocket
  setTimer(fn: () => void, ms: number): unknown
  clearTimer(handle: unknown): void
  random?: () => number
}

export type LiveClientEvents = {
  /** something changed; the page decides whether it needs to re-read */
  onEvent(event: LiveEvent): void
  /** the socket opened after a gap: anything may have changed meanwhile, so re-read */
  onReconnect(): void
  /** the server said the person may not listen to this organisation; nothing retries */
  onRefused?(): void
}

const FORBIDDEN = 403

function readTicket(answer: { status: number; body: unknown }): { ticket: string; path: string } | null {
  if (answer.status !== 200 || typeof answer.body !== 'object' || answer.body === null) return null
  const ticket: unknown = Reflect.get(answer.body, 'ticket')
  const path: unknown = Reflect.get(answer.body, 'path')
  return typeof ticket === 'string' && typeof path === 'string' && path.startsWith('/') ? { ticket, path } : null
}

/** Keep one organisation's live connection open until `close()`. */
export function connectLive(deps: LiveClientDeps, events: LiveClientEvents): { close(): void } {
  const random = deps.random ?? Math.random
  let closed = false
  let failures = 0
  let opened = false
  let socket: LiveSocket | null = null
  let retry: unknown = null
  let keepalive: unknown = null

  const stopKeepalive = (): void => {
    if (keepalive !== null) deps.clearTimer(keepalive)
    keepalive = null
  }

  const scheduleRetry = (): void => {
    if (closed) return
    retry = deps.setTimer(() => {
      retry = null
      void open()
    }, retryDelay(failures, random))
    failures += 1
  }

  const beat = (ws: LiveSocket): void => {
    keepalive = deps.setTimer(() => {
      ws.send(LIVE_PING)
      beat(ws)
    }, KEEPALIVE_MS)
  }

  async function open(): Promise<void> {
    let answer: { status: number; body: unknown }
    try {
      answer = await deps.fetchTicket(`${LIVE_TICKET_PATH}?org=${encodeURIComponent(deps.orgId)}`)
    } catch {
      // offline, or the network blinked: try again later
      scheduleRetry()
      return
    }
    if (closed) return
    if (answer.status === FORBIDDEN) {
      closed = true
      events.onRefused?.()
      return
    }
    const granted = readTicket(answer)
    if (!granted) {
      scheduleRetry()
      return
    }

    const url = new URL(`${granted.path}?ticket=${encodeURIComponent(granted.ticket)}`, deps.pageUrl)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    const ws = deps.openSocket(url.toString())
    socket = ws
    ws.onopen = () => {
      const afterAGap = opened || failures > 0
      opened = true
      failures = 0
      beat(ws)
      if (afterAGap) events.onReconnect()
    }
    ws.onmessage = (message) => {
      const event = parseLiveEvent(message.data)
      if (event) events.onEvent(event)
    }
    ws.onclose = () => {
      stopKeepalive()
      socket = null
      scheduleRetry()
    }
    // an error is always followed by a close, which does the work
    ws.onerror = null
  }

  void open()

  return {
    close() {
      closed = true
      if (retry !== null) deps.clearTimer(retry)
      retry = null
      stopKeepalive()
      socket?.close(1000, 'page closed')
    },
  }
}
