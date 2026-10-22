import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('./tiktok-creator', () => ({ getTikTokCreatorInfo: vi.fn() }))

import { judgeTikTokTarget } from './tiktok-target'
import type { TikTokCreatorInfo, TikTokOptions } from './tiktok-options'

const ACCOUNT: TikTokCreatorInfo = {
  nickname: 'UwU',
  username: 'uwumat9',
  avatarUrl: null,
  privacyOptions: ['PUBLIC_TO_EVERYONE', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY'],
  commentDisabled: false,
  duetDisabled: true,
  stitchDisabled: false,
  maxDurationSec: 600,
}

const VALID: TikTokOptions = {
  privacy: 'PUBLIC_TO_EVERYONE',
  allowComment: true,
  allowDuet: false,
  allowStitch: true,
  disclose: false,
  brandOrganic: false,
  brandedContent: false,
}

describe('judgeTikTokTarget (PRD-1 — the server re-checks what the sheet showed)', () => {
  it('turns a complete selection into the Content Posting API shape', () => {
    expect(judgeTikTokTarget(VALID, ACCOUNT)).toEqual({
      ok: true,
      postInfo: {
        privacy_level: 'PUBLIC_TO_EVERYONE',
        disable_comment: false,
        disable_duet: true,
        disable_stitch: false,
        brand_content_toggle: false,
        brand_organic_toggle: false,
      },
    })
  })

  it('refuses when the options are missing or malformed', () => {
    for (const bad of [undefined, null, {}, { ...VALID, privacy: 'EVERYONE' }, { ...VALID, allowComment: 'yes' }]) {
      const verdict = judgeTikTokTarget(bad, ACCOUNT)
      expect(verdict.ok).toBe(false)
    }
  })

  it('refuses the required-but-unmade audience choice (no default, ever)', () => {
    const verdict = judgeTikTokTarget({ ...VALID, privacy: null }, ACCOUNT)
    expect(verdict).toMatchObject({ ok: false, message: expect.stringContaining('Select who can watch') })
  })

  it('refuses an audience TikTok did not offer this account', () => {
    const verdict = judgeTikTokTarget({ ...VALID, privacy: 'MUTUAL_FOLLOW_FRIENDS' }, ACCOUNT)
    expect(verdict).toMatchObject({ ok: false, message: expect.stringContaining('not available') })
  })

  it('refuses disclosure with neither brand box ticked', () => {
    const verdict = judgeTikTokTarget({ ...VALID, disclose: true }, ACCOUNT)
    expect(verdict).toMatchObject({ ok: false, message: expect.stringContaining('Your brand') })
  })

  it('refuses branded content posted privately', () => {
    const verdict = judgeTikTokTarget({ ...VALID, privacy: 'SELF_ONLY', disclose: true, brandedContent: true }, ACCOUNT)
    expect(verdict).toMatchObject({ ok: false, message: expect.stringContaining('Only me') })
  })

  it('maps disclosure onto the two API toggles', () => {
    const verdict = judgeTikTokTarget({ ...VALID, disclose: true, brandOrganic: true, brandedContent: true }, ACCOUNT)
    expect(verdict).toMatchObject({ ok: true, postInfo: { brand_content_toggle: true, brand_organic_toggle: true } })
  })
})
