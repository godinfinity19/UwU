import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { QUIET_REFRESH_MS } from './freshness'
import { startQuietRefresh } from './quiet-refresh'

/**
 * An open page that hears nothing re-reads once a quarter of an hour (W-40):
 * the health check records an unchanged answer that often without telling the
 * pages, so a page left open would keep the times it was loaded with. A page
 * in a hidden tab waits until it is seen again.
 */

function page(visible = true) {
  const refresh = vi.fn()
  let isVisible = visible
  const quiet = startQuietRefresh({
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    isVisible: () => isVisible,
    refresh,
  })
  return {
    quiet,
    refresh,
    hide: () => {
      isVisible = false
    },
    show: () => {
      isVisible = true
      quiet.shown()
    },
  }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('startQuietRefresh', () => {
  it('re-reads a page in view once it has heard nothing for a quarter of an hour', () => {
    const { refresh } = page()

    vi.advanceTimersByTime(QUIET_REFRESH_MS - 1)
    expect(refresh).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('keeps re-reading every quarter hour while nothing else does', () => {
    const { refresh } = page()

    vi.advanceTimersByTime(3 * QUIET_REFRESH_MS)

    expect(refresh).toHaveBeenCalledTimes(3)
  })

  it('lets a hidden page wait, and re-reads it once when it is seen again', () => {
    const view = page()
    view.hide()

    vi.advanceTimersByTime(2 * QUIET_REFRESH_MS)
    expect(view.refresh).not.toHaveBeenCalled()

    view.show()
    view.show()
    expect(view.refresh).toHaveBeenCalledTimes(1)
  })

  it('does not re-read a page that is shown again before its quarter hour is up', () => {
    const view = page()
    view.hide()
    vi.advanceTimersByTime(QUIET_REFRESH_MS / 2)

    view.show()

    expect(view.refresh).not.toHaveBeenCalled()
  })

  it('does nothing more once stopped, when the page has read again or closed', () => {
    const view = page()
    view.quiet.stop()

    vi.advanceTimersByTime(2 * QUIET_REFRESH_MS)
    view.show()

    expect(view.refresh).not.toHaveBeenCalled()
  })
})
