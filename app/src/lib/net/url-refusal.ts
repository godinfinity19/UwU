import type { MessageKey } from '@/lib/messages'

/**
 * Why an address was refused, as a code, so a form or a connection's card can say it in either
 * language (`urlRefusalKey`). Kept apart from `safe-url.ts`, which is server-only, so the card's
 * wording (`lib/engines/errors.ts`) can name a refusal too.
 */
export const URL_REFUSALS = [
  'invalid',
  'credentials',
  'notHttps',
  'internalName',
  'privateAddress',
  'unresolvable',
  'resolvesPrivate',
] as const

export type UrlRefusal = (typeof URL_REFUSALS)[number]

const REFUSAL_KEY: Record<UrlRefusal, MessageKey> = {
  invalid: 'url.refused.invalid',
  credentials: 'url.refused.credentials',
  notHttps: 'url.refused.notHttps',
  internalName: 'url.refused.internalName',
  privateAddress: 'url.refused.privateAddress',
  unresolvable: 'url.refused.unresolvable',
  resolvesPrivate: 'url.refused.resolvesPrivate',
}

/** The message key for a refused address. */
export function urlRefusalKey(reason: UrlRefusal): MessageKey {
  return REFUSAL_KEY[reason]
}
