import 'server-only'

import type { Locale } from '@/lib/i18n'
import type { Stop } from '@/lib/ops/stops'
import { say, type PlatformCopy } from '@/lib/platform/copy'

import { dayAndClock, type WaitingServer } from './waiting-view'

/** A server whose return stopped, as the platform page shows it (ADR-221): what to look for, in the administrator's language. */
export type StopView = WaitingServer & Pick<Stop, 'step'> & { readonly look: string }

export function stopViews({ waiting, stops: words }: PlatformCopy, locale: Locale, stops: readonly Stop[]): readonly StopView[] {
  return stops.map(({ serverId, orgId, revision, organization, step, since }) => ({
    serverId,
    orgId,
    revision,
    step,
    name: organization || waiting.unnamed,
    since: say(step === 'reinstall' ? words.sent : waiting.since, { when: dayAndClock(since, locale) }),
    look: words.look[step],
  }))
}
