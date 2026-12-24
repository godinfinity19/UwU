import 'server-only'

import { clock, fullDate } from '@/lib/format'
import type { Locale } from '@/lib/i18n'

/** A server that waits for a person, as a card shows it, and what their word sends back: the server and its revision. */
export type WaitingServer = {
  readonly serverId: string
  readonly orgId: string
  readonly revision: number
  readonly name: string
  readonly since: string
}

/** A moment as these cards say one: its day and its clock. */
export function dayAndClock(iso: string, locale: Locale): string {
  return `${fullDate(iso, locale)}${locale === 'ar' ? '،' : ','} ${clock(iso, locale)}`
}
