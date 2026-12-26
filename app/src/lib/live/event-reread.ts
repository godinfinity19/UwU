/**
 * The page's re-read after live events (ADR-091). Nobody pressed anything for it, so it is the read that gives way
 * when the server says it sheds load (its cache is down): events are gathered for longer, and the page keeps what it
 * shows meanwhile. Only the page can tell this read apart: the server cannot, since `router.refresh()` asks the
 * same way after a press. Framework-free: `LiveUpdates` starts one per socket.
 */

/** How long a page waits after an event before it re-reads, so a burst of runs costs one read. */
const REREAD_AFTER_MS = 1_500
/* under `QUIET_AFTER_SECONDS` with room to spare, or a working run would be drawn as gone quiet; spread, so the
   pages of an installation do not all ask at one moment */
const SHED_AFTER_MS = 12_000
const SHED_SPREAD_MS = 6_000

export type EventRereadDeps = {
  setTimer(fn: () => void, ms: number): unknown
  clearTimer(handle: unknown): void
  isVisible(): boolean
  refresh(): void
  /** the server's time of the read the page shows */
  readAt(): number
  /** what that read said of the server */
  isShedding(): boolean
  random?: () => number
}

export function startEventReread(deps: EventRereadDeps) {
  const { random = Math.random } = deps
  let newest = 0
  let pending: unknown = null
  let staleWhileHidden = false

  const reread = (): void => {
    pending = null
    if (!deps.isVisible()) {
      staleWhileHidden = true
      return
    }
    if (newest > deps.readAt()) {
      newest = 0
      deps.refresh()
    }
  }
  const schedule = (): void => {
    if (pending !== null) return
    const wait = deps.isShedding() ? SHED_AFTER_MS + Math.floor(random() * SHED_SPREAD_MS) : REREAD_AFTER_MS
    pending = deps.setTimer(reread, wait)
  }

  return {
    /** An event, by the server's time of what it reports. */
    heard(at: number): void {
      if (at <= deps.readAt()) return
      newest = Math.max(newest, at)
      schedule()
    },
    /** The socket is back: what was missed cannot be known. */
    reconnected(): void {
      newest = Number.POSITIVE_INFINITY
      schedule()
    },
    /** The page is in view again. */
    shown(): void {
      if (!staleWhileHidden) return
      staleWhileHidden = false
      schedule()
    },
    stop(): void {
      if (pending !== null) deps.clearTimer(pending)
    },
  }
}
