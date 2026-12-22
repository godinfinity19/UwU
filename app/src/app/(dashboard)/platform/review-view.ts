import 'server-only'

import { clock, fullDate } from '@/lib/format'
import type { Locale } from '@/lib/i18n'
import type { Review, ReviewPost } from '@/lib/ops/review'
import { say, type PlatformCopy } from '@/lib/platform/copy'
import { PLATFORM_REGISTRY } from '@/lib/publishing/platforms'
import { isolate } from '@/lib/text'

/**
 * A handover that waits for a person, as the platform page shows it (ADR-201): every word already in the
 * administrator's language, and what their word sends back, the server, its revision and the posts they were shown.
 */
export type ReviewView = Pick<Review, 'serverId' | 'orgId' | 'revision' | 'starts'> & {
  readonly name: string
  readonly since: string
  /** where to look for each post, a sentence each */
  readonly posts: readonly string[]
  /** what else is not known of the server */
  readonly notes: readonly string[]
}

type Words = PlatformCopy['review']

export function reviewViews(words: Words, locale: Locale, reviews: readonly Review[]): readonly ReviewView[] {
  const when = (iso: string): string => `${fullDate(iso, locale)}${locale === 'ar' ? '،' : ','} ${clock(iso, locale)}`
  const postLine = ({ platform, account, clip, at }: ReviewPost): string =>
    say(words.post, { platform: PLATFORM_REGISTRY[platform].name, account: isolate(account), clip, when: when(at) })

  return reviews.map(({ serverId, orgId, revision, starts, organization, since, posts, silent }) => ({
    serverId,
    orgId,
    revision,
    starts,
    name: organization || words.unnamed,
    since: say(words.since, { when: when(since) }),
    posts: posts.map(postLine),
    notes: [...(starts.length > 0 && posts.length === 0 ? [say(words.unmatched, { when: when(since) })] : []), ...(silent ? [words.silent] : [])],
  }))
}
