import { describe, expect, it } from 'vitest'

import { canPlayAlphaWebm, type MediaEnvironment } from './alpha-video'

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36'
const SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'
const IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/141.0 Mobile/15E148 Safari/604.1'
const FIREFOX = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:142.0) Gecko/20100101 Firefox/142.0'

const env = (userAgent: string, overrides: Partial<MediaEnvironment> = {}): MediaEnvironment => ({
  userAgent,
  platform: 'Win32',
  maxTouchPoints: 0,
  canPlayType: () => 'probably',
  ...overrides,
})

describe('canPlayAlphaWebm', () => {
  it('plays the transparent loop where VP9 keeps its alpha', () => {
    expect(canPlayAlphaWebm(env(CHROME))).toBe(true)
    expect(canPlayAlphaWebm(env(FIREFOX))).toBe(true)
  })

  it('keeps the still on WebKit, which drops the alpha plane', () => {
    expect(canPlayAlphaWebm(env(SAFARI, { platform: 'MacIntel' }))).toBe(false)
    expect(canPlayAlphaWebm(env(IPHONE_CHROME, { platform: 'iPhone' }))).toBe(false)
  })

  it('treats an iPad that reports itself as a Mac as WebKit', () => {
    expect(canPlayAlphaWebm(env(SAFARI.replace('Version/18.0 Safari', 'Version/18.0 Mobile Safari'), { platform: 'MacIntel', maxTouchPoints: 5 }))).toBe(false)
    expect(canPlayAlphaWebm(env(CHROME, { platform: 'MacIntel', maxTouchPoints: 5 }))).toBe(false)
  })

  it('needs the browser to say it can play WebM at all', () => {
    expect(canPlayAlphaWebm(env(CHROME, { canPlayType: () => '' }))).toBe(false)
  })

  it('answers yes on the server, where there is no browser to ask', () => {
    expect(canPlayAlphaWebm(null)).toBe(true)
  })
})
