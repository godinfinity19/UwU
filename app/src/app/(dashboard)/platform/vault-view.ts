import { say } from '@/lib/platform/copy'
import type { VaultCopy } from '@/lib/platform/vault-copy'
import type { Locale } from '@/lib/i18n'
import { isolate } from '@/lib/text'
import type { OrganizationStanding, WaitingCall } from '@/lib/vault-functions/operator'

/** What the Vault cards show, already in the reader's words: nothing is formatted in the browser. */

export type GrantView = { readonly id: string; readonly fn: string; readonly usage: string; readonly state: 'standing' | 'revoked' | 'ended' }
export type ConsumerView = { readonly id: string; readonly name: string; readonly kind: string; readonly revoked: boolean; readonly grants: readonly GrantView[] }
export type StandingView = { readonly org: string; readonly name: string; readonly consumers: readonly ConsumerView[] }
export type WaitingView = { readonly org: string; readonly consumer: string; readonly requestId: string; readonly fn: string; readonly organization: string; readonly since: string }

const day = (locale: Locale, at: number | string): string =>
  new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(at))

export function standingView(words: VaultCopy, locale: Locale, standing: OrganizationStanding, nowMs: number = Date.now()): StandingView {
  return {
    org: standing.id,
    name: standing.name,
    consumers: standing.consumers.map((consumer) => ({
      id: consumer.id,
      name: consumer.name,
      kind: words.kinds[consumer.kind],
      revoked: consumer.revoked,
      grants: consumer.grants.map((grant) => ({
        id: grant.id,
        fn: grant.fn,
        usage: say(words.usage, { used: grant.used, budget: grant.budgetUnits, date: isolate(day(locale, grant.expiresAt)) }),
        state: grant.revoked ? 'revoked' : grant.expiresAt <= nowMs ? 'ended' : 'standing',
      })),
    })),
  }
}

export function waitingViews(words: VaultCopy, locale: Locale, calls: readonly WaitingCall[]): readonly WaitingView[] {
  return calls.map((call) => ({ ...call, since: say(words.waiting.since, { date: isolate(day(locale, call.since)) }) }))
}
