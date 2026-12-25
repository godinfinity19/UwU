import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { QUIET_AFTER_SECONDS } from '@/lib/progress/model'

import { startEventReread } from './event-reread'

/** The page's re-read after live events: nobody pressed anything for it, so it is what gives way. */

const READ_AT = 1_000

let refresh: ReturnType<typeof vi.fn<() => void>>
let isVisible: boolean
let isShedding: boolean

const start = (random = () => 0) =>
  startEventReread({
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    isVisible: () => isVisible,
    refresh,
    readAt: () => READ_AT,
    isShedding: () => isShedding,
    random,
  })

beforeEach(() => {
  vi.useFakeTimers()
  refresh = vi.fn<() => void>()
  isVisible = true
  isShedding = false
})

afterEach(() => vi.useRealTimers())

describe('startEventReread', () => {
  it('reads once, a second and a half after a burst of newer events', () => {
    const page = start()
    page.heard(READ_AT + 1)
    page.heard(READ_AT + 2)
    vi.advanceTimersByTime(1_499)
    expect(refresh).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('reads nothing for an event no newer than what the page shows', () => {
    start().heard(READ_AT)
    vi.runAllTimers()
    expect(refresh).not.toHaveBeenCalled()
  })

  it('gives an event the page already shows no timer for a newer one to ride on', () => {
    isShedding = true
    const page = start()
    page.heard(READ_AT)
    vi.advanceTimersByTime(11_000)
    page.heard(READ_AT + 1)
    vi.advanceTimersByTime(1_000)
    expect(refresh).not.toHaveBeenCalled()
  })

  it('keeps one read waiting at a time, so a later event is never read on an earlier one’s timer', () => {
    isShedding = true
    const page = start()
    page.heard(READ_AT + 1)
    vi.advanceTimersByTime(11_000)
    page.heard(READ_AT + 2)
    vi.advanceTimersByTime(2_000)
    page.heard(READ_AT + 3)
    vi.advanceTimersByTime(11_000)
    expect(refresh).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1_000)
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  it('waits for a hidden page to be seen', () => {
    const page = start()
    isVisible = false
    page.heard(READ_AT + 1)
    vi.advanceTimersByTime(60_000)
    expect(refresh).not.toHaveBeenCalled()
    isVisible = true
    page.shown()
    vi.advanceTimersByTime(1_500)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('reads again after a gap in the socket', () => {
    start().reconnected()
    vi.advanceTimersByTime(1_500)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('reads nothing once stopped', () => {
    const page = start()
    page.heard(READ_AT + 1)
    page.stop()
    vi.runAllTimers()
    expect(refresh).not.toHaveBeenCalled()
  })

  it.each([
    ['soonest', 0, 12_000],
    ['latest', 0.999_999, 18_000],
  ])('while the server sheds, waits about a quarter of a minute (%s), many events still one read', (_which, random, ms) => {
    isShedding = true
    const page = start(() => random)
    page.heard(READ_AT + 1)
    vi.advanceTimersByTime(ms - 1_000)
    page.heard(READ_AT + 2)
    expect(refresh).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1_000)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('never waits so long that a working run would be drawn as gone quiet', () => {
    isShedding = true
    start(() => 0.999_999).heard(READ_AT + 1)
    // a third of the quiet limit is left for the producer's own pause between reports
    vi.advanceTimersByTime((QUIET_AFTER_SECONDS * 1_000 * 2) / 3)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('goes back to its usual wait as soon as a read says the server no longer sheds', () => {
    isShedding = true
    const page = start()
    page.heard(READ_AT + 1)
    vi.advanceTimersByTime(12_000)
    isShedding = false
    page.heard(READ_AT + 2)
    vi.advanceTimersByTime(1_500)
    expect(refresh).toHaveBeenCalledTimes(2)
  })
})
