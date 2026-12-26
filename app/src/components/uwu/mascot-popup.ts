import type { MessageKey } from '@/lib/i18n'

import type { UwuState } from './Uwu'

/**
 * What the mascot says and which pose it holds — the pure half of
 * `useMascot.tsx`, kept apart so it can be read and tested without React.
 *
 * Only the poses something raises have words, and the words are message keys:
 * the mascot may not claim what the product does not do (ISSUES `W-19`). Any
 * other pose of the 22 in `Uwu.tsx` reads as the welcome.
 */

export type MascotTone = 'ok' | 'bad' | 'info' | 'brand'
export type MascotCopy = {
  badge: MessageKey
  title: MessageKey
  desc?: MessageKey
  tone: MascotTone
  /** Read out by the popup itself: nothing else on the page says it. */
  announce?: true
  /** Words alone on a phone: it stays until closed, and the figure would stand over the page's own controls. */
  wordsOnlyOnPhone?: true
}

/** The browser's connection, with a short "back online" after an outage. */
export type Network = 'online' | 'offline' | 'recovered'

/** A raised pose with the words its caller already chose, if any. */
export type MascotEvent = {
  state: UwuState
  durationMs?: number
  /** Already worded by the caller; replaces the pose's own title. */
  title?: string
  /** Already worded by the caller — a toast's text, a server's answer. */
  message?: string
  /** A notice with words of its own, whatever its pose says. */
  copy?: MascotCopy
}

export type MascotPopup = {
  key: string
  pose: UwuState
  copy: MascotCopy
  title?: string
  message?: string
  /** What only the mascot says is announced here; a toast is announced by the workspace's own live region. */
  announce: boolean
}

export const WELCOME: MascotCopy = { badge: 'mascot.badge.hello', title: 'mascot.welcome', tone: 'brand' }

/** Words for the poses something raises. */
export const COPY: ReadonlyMap<UwuState, MascotCopy> = new Map<UwuState, MascotCopy>([
  ['welcome', WELCOME],
  ['working', { badge: 'mascot.badge.working', title: 'mascot.working', tone: 'brand' }],
  ['success', { badge: 'mascot.badge.done', title: 'mascot.success', tone: 'ok' }],
  ['problem', { badge: 'mascot.badge.problem', title: 'mascot.problem', tone: 'bad' }],
  ['login', { badge: 'mascot.badge.signedIn', title: 'mascot.login', tone: 'ok' }],
  ['email', { badge: 'mascot.badge.email', title: 'mascot.email', desc: 'mascot.email.desc', tone: 'info' }],
  ['results', { badge: 'mascot.badge.note', title: 'mascot.note', tone: 'info' }],
])

/** The page came back by itself on a new release (`lib/reload-once.ts`). */
export const UPDATED: MascotCopy = { badge: 'mascot.badge.note', title: 'mascot.updated', desc: 'mascot.updated.desc', tone: 'info', announce: true, wordsOnlyOnPhone: true }

const OFFLINE: MascotCopy = { badge: 'mascot.badge.offline', title: 'mascot.offline', desc: 'mascot.offline.desc', tone: 'bad' }
const ONLINE: MascotCopy = { badge: 'mascot.badge.online', title: 'mascot.online', tone: 'ok' }

/** The pose now: the network first, then a raised pose, then the rest pose. */
export function poseFor(network: Network, event: Pick<MascotEvent, 'state'> | null, rest: UwuState): UwuState {
  if (network === 'offline') return 'problem'
  if (network === 'recovered') return 'success'
  return event?.state ?? rest
}

/** The popup to show, if any — the network's notice outranks a raised pose. */
export function popupFor(network: Network, event: (MascotEvent & { id: number }) | null): MascotPopup | null {
  if (network === 'offline') return { key: 'offline', pose: 'problem', copy: OFFLINE, announce: true }
  if (network === 'recovered') return { key: 'online', pose: 'success', copy: ONLINE, announce: true }
  if (!event) return null
  const copy = event.copy ?? COPY.get(event.state) ?? WELCOME
  return {
    key: String(event.id),
    pose: event.state,
    copy,
    title: event.title,
    message: event.message,
    announce: copy.announce ?? false,
  }
}
