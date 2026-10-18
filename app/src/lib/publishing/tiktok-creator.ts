import 'server-only'

import { z } from 'zod'

import { UserFacingError } from '@/lib/errors'
import { resilientFetch } from '@/lib/net/resilient-fetch'
import { SECRET_KEYS, getSecret } from '@/lib/secrets'
import { TIKTOK_PRIVACY, type TikTokCreatorInfo, type TikTokPrivacy } from './tiktok-options'

/**
 * `creator_info/query` — the call TikTok requires BEFORE the publish screen is
 * drawn.
 *
 * It is not an optimisation. The screen has to show the creator which account
 * they are posting as, offer only the audiences their account actually allows,
 * and reflect their own comment / duet / stitch settings. None of that can be
 * guessed, and guessing is precisely what App Review rejects: a private account
 * offered a "Everyone" option, or a duet switch that appears on for a creator who
 * turned duet off, is a failed submission.
 *
 * So this is called every time the sheet opens, never cached across sessions —
 * a creator can change these settings in the TikTok app between two publishes,
 * and a stale answer is worse than a slow one here.
 */

const responseSchema = z.object({
  data: z
    .object({
      creator_avatar_url: z.string().optional(),
      creator_username: z.string().optional(),
      creator_nickname: z.string().optional(),
      privacy_level_options: z.array(z.string()).optional(),
      comment_disabled: z.boolean().optional(),
      duet_disabled: z.boolean().optional(),
      stitch_disabled: z.boolean().optional(),
      max_video_post_duration_sec: z.number().optional(),
    })
    .optional(),
  error: z
    .object({ code: z.string().optional(), message: z.string().optional() })
    .optional(),
})

const ENDPOINT = 'https://open.tiktokapis.com/v2/post/publish/creator_info/query/'
const TIMEOUT_MS = 12000

function isPrivacy(value: string): value is TikTokPrivacy {
  return (TIKTOK_PRIVACY as readonly string[]).includes(value)
}

export async function getTikTokCreatorInfo(orgId: string): Promise<TikTokCreatorInfo> {
  const token = await getSecret(orgId, SECRET_KEYS.tiktokAccessToken)
  if (!token) {
    throw new UserFacingError('TikTok is not connected. Sign in from the Connections page first.')
  }

  const res = await resilientFetch(ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })

  const json: unknown = await res.json().catch(() => null)
  const parsed = responseSchema.safeParse(json)

  if (!res.ok || !parsed.success || !parsed.data.data) {
    const code = parsed.success ? parsed.data.error?.code : undefined
    /* An expired or revoked token is the common case and the creator can fix it,
       so it is said plainly rather than logged as a server fault. */
    if (res.status === 401 || code === 'access_token_invalid') {
      throw new UserFacingError('TikTok connection expired. Sign in again from the Connections page.')
    }
    if (code === 'spam_risk_too_many_posts') {
      throw new UserFacingError('TikTok is temporarily blocking posts — daily posting limit reached.')
    }
    console.error('[tiktok/creator-info]', res.status, JSON.stringify(json)?.slice(0, 300))
    throw new UserFacingError('Could not read your TikTok account settings. Please try again shortly.')
  }

  const d = parsed.data.data

  /* Only the options TikTok actually sent. Widening this list is how a private
     account ends up being offered a public audience — which the API would then
     refuse, after the upload. */
  const privacyOptions = (d.privacy_level_options ?? []).filter(isPrivacy)

  return {
    nickname: d.creator_nickname?.trim() || d.creator_username?.trim() || 'Your account',
    username: d.creator_username?.trim() || '',
    avatarUrl: d.creator_avatar_url ?? null,
    privacyOptions,
    commentDisabled: d.comment_disabled ?? false,
    duetDisabled: d.duet_disabled ?? false,
    stitchDisabled: d.stitch_disabled ?? false,
    maxDurationSec: d.max_video_post_duration_sec ?? 0,
  }
}
