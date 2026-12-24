import 'server-only'

import type { Locale } from '@/lib/i18n'
import type { Review, ReviewPost } from '@/lib/ops/review'
import { say, type PlatformCopy } from '@/lib/platform/copy'
import { PLATFORM_REGISTRY } from '@/lib/publishing/platforms'
import { isolate } from '@/lib/text'

import { dayAndClock, type WaitingServer } from './waiting-view'

/**
 * A handover that waits for a person, as the platform page shows it (ADR-201): every word already in the
 * administrator's language, and what their word sends back, the server, its revision and the posts they were shown.
 */
export type ReviewView = WaitingServer & Pick<Review, 'starts'> & {
  /** where to look for each post, a sentence each */
  readonly posts: readonly string[]
  /** what else is not known of the server */
  readonly notes: readonly string[]
}

export function reviewViews({ waiting, review: words }: PlatformCopy, locale: Locale, reviews: readonly Review[]): readonly ReviewView[] {
  const when = (iso: string): string => dayAndClock(iso, locale)
  const postLine = ({ platform, account, clip, at }: ReviewPost): string =>
    say(words.post, { platform: PLATFORM_REGISTRY[platform].name, account: isolate(account), clip, when: when(at) })

  return reviews.map(({ serverId, orgId, revision, starts, organization, since, posts, silent }) => ({
    serverId,
    orgId,
    revision,
    starts,
    name: organization || waiting.unnamed,
    since: say(waiting.since, { when: when(since) }),
    posts: posts.map(postLine),
    notes: [...(starts.length > 0 && posts.length === 0 ? [say(words.unmatched, { when: when(since) })] : []), ...(silent ? [words.silent] : [])],
  }))
}
