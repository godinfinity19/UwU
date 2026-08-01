/**
 * TikTok's mandatory publish-UX rules, as pure functions.
 *
 * ## Why this is a module and not a component
 *
 * TikTok does not merely *recommend* this screen — the Content Posting API
 * guidelines make a specific set of controls a condition of passing App Review
 * for `video.publish`. Until they exist the app stays on `video.upload`, which
 * only drops a draft into the creator's Inbox. So these rules are a contract with
 * a reviewer, not a design preference.
 *
 * Keeping them here rather than inside JSX means the same verdicts can be
 * re-checked on the server before anything is sent, and can be tested without
 * rendering anything — which matters, because "the publish button was enabled
 * when it should not have been" is exactly the failure a reviewer looks for.
 *
 * Every rule below is one TikTok states explicitly:
 *
 *  · the privacy selector opens with **nothing chosen** — no default;
 *  · a private account may not choose a public audience (the API simply omits
 *    the option, so we never invent one it did not send);
 *  · comment / duet / stitch follow the creator's own account settings, and a
 *    switch the account has turned off is shown OFF and disabled, not hidden;
 *  · disclosing commercial content forces a choice between "your brand" and
 *    "branded content" — at least one;
 *  · **branded content cannot be posted privately**;
 *  · the music-usage declaration must be visible before posting, and its wording
 *    changes with the disclosure.
 */

export const TIKTOK_PRIVACY = [
  'PUBLIC_TO_EVERYONE',
  'MUTUAL_FOLLOW_FRIENDS',
  'FOLLOWER_OF_CREATOR',
  'SELF_ONLY',
] as const

export type TikTokPrivacy = (typeof TIKTOK_PRIVACY)[number]

/** Arabic labels. `SELF_ONLY` is "private" in TikTok's own UI wording. */
export const PRIVACY_LABEL_AR: Record<TikTokPrivacy, string> = {
  PUBLIC_TO_EVERYONE: 'الجميع',
  MUTUAL_FOLLOW_FRIENDS: 'الأصدقاء (متابعة متبادلة)',
  FOLLOWER_OF_CREATOR: 'المتابعون',
  SELF_ONLY: 'أنا فقط (خاص)',
}

/** What `creator_info/query` tells us about the connected account, normalized. */
export type TikTokCreatorInfo = {
  nickname: string
  username: string
  avatarUrl: string | null
  /** Exactly the options TikTok offered — never widened. */
  privacyOptions: TikTokPrivacy[]
  commentDisabled: boolean
  duetDisabled: boolean
  stitchDisabled: boolean
  maxDurationSec: number
}

/** The creator's choices. `privacy: null` is the required initial state. */
export type TikTokOptions = {
  privacy: TikTokPrivacy | null
  allowComment: boolean
  allowDuet: boolean
  allowStitch: boolean
  /** "Disclose video content" — the master switch for commercial disclosure. */
  disclose: boolean
  /** Promoting the creator's own brand. */
  brandOrganic: boolean
  /** A paid partnership with a third party. */
  brandedContent: boolean
}

/**
 * The starting state. Interaction switches follow the account: a creator who has
 * duet turned off should not open this screen with duet apparently on.
 */
export function defaultTikTokOptions(info: TikTokCreatorInfo): TikTokOptions {
  return {
    privacy: null, // ← required: no default audience, ever
    allowComment: !info.commentDisabled,
    allowDuet: !info.duetDisabled,
    allowStitch: !info.stitchDisabled,
    disclose: false,
    brandOrganic: false,
    brandedContent: false,
  }
}

/** The label TikTok will stamp on the post, or null when nothing is disclosed. */
export function complianceLabelAr(o: TikTokOptions): string | null {
  if (!o.disclose) return null
  // Branded content outranks: a paid partnership is the stronger claim.
  if (o.brandedContent) return 'سيظهر على الفيديو: «شراكة مدفوعة»'
  if (o.brandOrganic) return 'سيظهر على الفيديو: «محتوى ترويجي»'
  return null
}

export type Declaration = {
  /** Arabic sentence shown above the publish button. */
  textAr: string
  /** Policies the creator is agreeing to, in the order TikTok lists them. */
  links: Array<{ labelAr: string; href: string }>
}

const MUSIC_URL = 'https://www.tiktok.com/legal/page/global/music-usage-confirmation/en'
const BRANDED_URL = 'https://www.tiktok.com/legal/page/global/bc-policy/en'

/**
 * The declaration must be on screen BEFORE posting, and its wording depends on
 * what was disclosed — branded content adds the Branded Content Policy.
 */
export function declaration(o: TikTokOptions): Declaration {
  const branded = o.disclose && o.brandedContent
  return {
    textAr: branded
      ? 'بالنشر، أنت توافق على سياسة المحتوى المدعوم وتأكيد استخدام الموسيقى من تيك توك.'
      : 'بالنشر، أنت توافق على تأكيد استخدام الموسيقى من تيك توك.',
    links: branded
      ? [
          { labelAr: 'سياسة المحتوى المدعوم', href: BRANDED_URL },
          { labelAr: 'تأكيد استخدام الموسيقى', href: MUSIC_URL },
        ]
      : [{ labelAr: 'تأكيد استخدام الموسيقى', href: MUSIC_URL }],
  }
}

/**
 * Why publishing is refused, in Arabic — empty means it may proceed.
 *
 * Returned as a LIST rather than a boolean so the screen can say which rule is
 * unmet instead of presenting a disabled button with no explanation. A disabled
 * control that does not say why is the same defect as a button that does nothing.
 */
export function blockers(o: TikTokOptions, info: TikTokCreatorInfo | null): string[] {
  const out: string[] = []

  if (!info) {
    out.push('لم نتمكن من قراءة إعدادات حسابك على تيك توك بعد.')
    return out
  }

  if (!o.privacy) {
    out.push('اختر من يمكنه مشاهدة هذا الفيديو — لا يوجد اختيار افتراضي.')
  }

  if (o.disclose && !o.brandOrganic && !o.brandedContent) {
    out.push('حدّدت أن المحتوى تجاري — اختر «علامتك التجارية» أو «محتوى مدعوم» أو كليهما.')
  }

  /* TikTok refuses this combination outright: a paid partnership cannot be
     posted where nobody can see it. Caught here so the creator is told, rather
     than discovering it as an API error after the upload. */
  if (o.disclose && o.brandedContent && o.privacy === 'SELF_ONLY') {
    out.push('المحتوى المدعوم لا يمكن نشره بخصوصية «أنا فقط». اختر جمهورًا آخر.')
  }

  return out
}

/** The shape the Content Posting API wants, built only from a valid selection. */
export type TikTokPostInfo = {
  privacy_level: TikTokPrivacy
  disable_comment: boolean
  disable_duet: boolean
  disable_stitch: boolean
  brand_content_toggle: boolean
  brand_organic_toggle: boolean
}

/** Null when the options are not publishable — the caller must show `blockers`. */
export function toPostInfo(o: TikTokOptions, info: TikTokCreatorInfo | null): TikTokPostInfo | null {
  if (blockers(o, info).length > 0 || !o.privacy) return null
  return {
    privacy_level: o.privacy,
    // The API asks the inverse question to the switch, which is an easy thing to
    // get backwards silently — the creator would see "comments on" and post with
    // them off.
    disable_comment: !o.allowComment,
    disable_duet: !o.allowDuet,
    disable_stitch: !o.allowStitch,
    brand_content_toggle: o.disclose && o.brandedContent,
    brand_organic_toggle: o.disclose && o.brandOrganic,
  }
}
