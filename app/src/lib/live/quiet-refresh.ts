import { QUIET_REFRESH_MS } from './freshness'

/** What a quiet refresh needs from the page: timers, whether it is in view, and how to re-read. */
export type QuietRefreshDeps = {
  setTimer(fn: () => void, ms: number): unknown
  clearTimer(handle: unknown): void
  isVisible(): boolean
  refresh(): void
}

/**
 * Re-read a page that has heard nothing for a quarter of an hour (W-40). The
 * health check records an unchanged answer that often without telling the
 * pages, so a page left open would keep the "Last checked" times, and miss the
 * late-check warning, it was loaded with. A hidden page waits until it is seen.
 * Framework-free: `LiveUpdates` starts one per read and stops it on the next.
 */
export function startQuietRefresh(
  deps: QuietRefreshDeps,
  ms: number = QUIET_REFRESH_MS,
): { shown(): void; stop(): void } {
  let timer: unknown = null
  let due = false
  let stopped = false

  const reread = (): void => {
    due = false
    deps.refresh()
    arm()
  }

  function arm(): void {
    timer = deps.setTimer(() => {
      if (deps.isVisible()) reread()
      else due = true
    }, ms)
  }

  arm()

  return {
    shown() {
      if (due && !stopped) reread()
    },
    stop() {
      stopped = true
      deps.clearTimer(timer)
    },
  }
}
