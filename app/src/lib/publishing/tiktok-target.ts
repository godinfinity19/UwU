import 'server-only'

import { getTikTokCreatorInfo } from './tiktok-creator'
import { blockers, tikTokOptionsSchema, toPostInfo, type TikTokCreatorInfo, type TikTokPostInfo } from './tiktok-options'

/**
 * The server's verdict on a TikTok publish target (ISSUES `PRD-1`).
 *
 * The sheet already refuses to submit while `blockers()` is non-empty, but a
 * Server Action is a public HTTP endpoint: anything the browser can send, anyone
 * can send. So the same rules run again here, against a FRESH `creator_info` —
 * the creator may have changed their account between the sheet opening and the
 * click, and TikTok judges the post against the account as it is now.
 */

export type TikTokTargetVerdict =
  | { ok: true; postInfo: TikTokPostInfo }
  | { ok: false; message: string }

/** Pure half: options + the account as TikTok describes it → a verdict. */
export function judgeTikTokTarget(rawOptions: unknown, info: TikTokCreatorInfo): TikTokTargetVerdict {
  const parsed = tikTokOptionsSchema.safeParse(rawOptions)
  if (!parsed.success) {
    return { ok: false, message: 'TikTok needs its publish options — open the TikTok row and make your selections.' }
  }
  /* The audience list is TikTok's, not ours: an option the account was never
     offered (a private account choosing "Everyone") is refused even though the
     value itself is a valid enum member. */
  if (parsed.data.privacy && !info.privacyOptions.includes(parsed.data.privacy)) {
    return { ok: false, message: 'That audience is not available for this TikTok account. Choose one of the options TikTok offers.' }
  }
  const unmet = blockers(parsed.data, info)
  const first = unmet[0]
  if (first) return { ok: false, message: first }
  const postInfo = toPostInfo(parsed.data, info)
  if (!postInfo) return { ok: false, message: 'TikTok publish options are incomplete.' }
  return { ok: true, postInfo }
}

/** Effectful half: fetches the account state, then judges. */
export async function judgeTikTokTargetForOrg(orgId: string, rawOptions: unknown): Promise<TikTokTargetVerdict> {
  const info = await getTikTokCreatorInfo(orgId)
  return judgeTikTokTarget(rawOptions, info)
}
