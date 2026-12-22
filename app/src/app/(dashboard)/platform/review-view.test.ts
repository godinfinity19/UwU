import { describe, expect, it } from 'vitest'

import type { Review } from '@/lib/ops/review'
import { platformCopy } from '@/lib/platform/copy'
import { isolate } from '@/lib/text'

import { reviewViews } from './review-view'

const REVIEW: Review = {
  serverId: '6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f11',
  orgId: '11111111-1111-4111-8111-111111111111',
  revision: 3,
  organization: 'Nora Shop',
  since: '2026-12-21T20:00:00.000Z',
  starts: ['a0000000-0000-4000-8000-000000000001'],
  posts: [{ platform: 'x', account: '@nora', clip: 3, at: '2026-12-21T13:04:00.000Z' }],
  silent: false,
}
const en = platformCopy('en').review
const only = (review: Review, locale: 'en' | 'ar' = 'en') => reviewViews(platformCopy(locale).review, locale, [review])[0]

describe('a waiting handover in words', () => {
  it('says whose server it is, since when it waits, and which post to look for where', () => {
    expect(only(REVIEW)).toEqual({
      serverId: REVIEW.serverId,
      orgId: REVIEW.orgId,
      revision: 3,
      starts: REVIEW.starts,
      name: 'Nora Shop',
      since: 'Waiting since 21 Dec 2026, 22:00.',
      posts: [`X, ${isolate('@nora')}: clip 3, sent 21 Dec 2026, 15:04`],
      notes: [],
    })
  })

  it('says where to look when no record says which post it was', () => {
    expect(only({ ...REVIEW, posts: [] })?.notes).toEqual([
      'No record says which post it was. Look at the organization’s accounts for the last posts before 21 Dec 2026, 22:00.',
    ])
  })

  it('says that the engine stayed silent, and asks for no post when none is unknown', () => {
    expect(only({ ...REVIEW, starts: [], posts: [], silent: true })?.notes).toEqual([en.silent])
  })

  it('names an organisation without a name, and speaks Arabic to an Arabic reader', () => {
    expect(only({ ...REVIEW, organization: '' })?.name).toBe('An organization without a name')
    const arabic = only({ ...REVIEW, silent: true }, 'ar')
    expect(arabic?.posts[0]).toContain('المقطع 3')
    expect(arabic?.notes).toEqual([platformCopy('ar').review.silent])
  })
})
