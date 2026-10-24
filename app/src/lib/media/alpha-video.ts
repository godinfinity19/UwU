/**
 * Can this browser play a VP9 WebM with its alpha channel?
 *
 * WebKit (Safari, and every browser on iOS, which all run WebKit) decodes VP9
 * but drops the alpha plane, so a transparent loop would arrive on a black box:
 * those browsers get the still instead. Chromium and Firefox keep the alpha.
 * The answer is used by the mascot's loops and by the hero's factory loop.
 */

export type MediaEnvironment = {
  userAgent: string
  platform: string
  maxTouchPoints: number
  canPlayType: (type: string) => string
}

/** Safari on a Mac, or any browser on an iPhone or iPad (iPadOS reports a Mac with touch). */
export function isAppleWebKit({ userAgent, platform, maxTouchPoints }: Omit<MediaEnvironment, 'canPlayType'>): boolean {
  const safari = /Safari/i.test(userAgent) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|FxiOS/i.test(userAgent)
  const ios = /iPad|iPhone|iPod/.test(userAgent) || (platform === 'MacIntel' && maxTouchPoints > 1)
  return safari || ios
}

function browserEnvironment(): MediaEnvironment | null {
  if (typeof document === 'undefined' || typeof navigator === 'undefined') return null
  const probe = document.createElement('video')
  return {
    userAgent: navigator.userAgent || '',
    platform: navigator.platform || '',
    maxTouchPoints: navigator.maxTouchPoints || 0,
    canPlayType: (type) => (probe.canPlayType ? probe.canPlayType(type) : ''),
  }
}

/** True on the server, so markup rendered there never assumes the still-only path. */
export function canPlayAlphaWebm(environment: MediaEnvironment | null = browserEnvironment()): boolean {
  if (environment === null) return true
  if (isAppleWebKit(environment)) return false
  return Boolean(environment.canPlayType('video/webm; codecs="vp9"') || environment.canPlayType('video/webm'))
}
