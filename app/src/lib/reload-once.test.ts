import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { AGAIN_AFTER_MS, openAgain, reloadOnce, takeReloadNotice } from './reload-once'

/** A tab: its own memory for as long as it is open, and its address. */
function openTab(href = 'https://dashboard.example.com/login?next=/runs#top') {
  const kept = new Map<string, string>()
  const replace = vi.fn<(address: string) => void>()
  vi.stubGlobal('window', {
    location: { href, replace },
    sessionStorage: {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
    },
  })
  return { replace, kept }
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-26T10:34:24Z') })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('a page from an earlier build opens itself again (BUG-125)', () => {
  it('goes to its own address by a plain visit, so nothing pressed is sent a second time', () => {
    const { replace } = openTab()
    expect(reloadOnce()).toBe(true)
    expect(replace).toHaveBeenCalledExactlyOnceWith('https://dashboard.example.com/login?next=/runs')
  })

  it('does it once: a page that fails again stays, with its button', () => {
    const { replace } = openTab()
    reloadOnce()
    vi.advanceTimersByTime(AGAIN_AFTER_MS - 1)
    expect(reloadOnce()).toBe(false)
    expect(replace).toHaveBeenCalledTimes(1)
  })

  it('does it again for the next release', () => {
    const { replace } = openTab()
    reloadOnce()
    vi.advanceTimersByTime(AGAIN_AFTER_MS)
    expect(reloadOnce()).toBe(true)
    expect(replace).toHaveBeenCalledTimes(2)
  })

  it('stays where the browser keeps nothing, since nothing would stop it from going round', () => {
    const replace = vi.fn()
    vi.stubGlobal('window', {
      location: { href: 'https://dashboard.example.com/login', replace },
      get sessionStorage(): Storage {
        throw new Error('storage is refused')
      },
    })
    expect(reloadOnce()).toBe(false)
    expect(replace).not.toHaveBeenCalled()
    expect(takeReloadNotice()).toBe(false)
  })

  it('takes a note it cannot read for none, and stays from then on', () => {
    const { replace, kept } = openTab()
    reloadOnce()
    for (const key of kept.keys()) kept.set(key, 'nonsense')
    expect(reloadOnce()).toBe(true)
    expect(reloadOnce()).toBe(false)
    expect(replace).toHaveBeenCalledTimes(2)
  })
})

describe('the person is told once that the page opened itself again', () => {
  it('says so on the page that came back, and not on the one after it', () => {
    openTab()
    expect(takeReloadNotice()).toBe(false)
    reloadOnce()
    expect(takeReloadNotice()).toBe(true)
    expect(takeReloadNotice()).toBe(false)
  })

  it('says nothing after the page was opened again by the person', () => {
    const { replace } = openTab()
    openAgain()
    expect(replace).toHaveBeenCalledTimes(1)
    expect(takeReloadNotice()).toBe(false)
  })
})
