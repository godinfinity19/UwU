import type { Platform } from '@/lib/types'

/**
 * Platform → the public URL of a published post, or null when there isn't one.
 *
 * **Client-safe by design.** This used to live inside `lib/data/clips.ts`, which
 * imports the Supabase service-role client — so any client component that wanted
 * an "open on the platform" link had no way to reach it, and the alternative was
 * to re-declare the map at the call site. Two copies of "which platforms have a
 * public link" is exactly the drift that produces a dead link on one screen and a
 * correct one on another. One module, no server imports.
 *
 * Three of the five genuinely return null, and each for its own reason. Returning
 * a plausible-looking URL instead would be worse than returning nothing: the card
 * shows no link rather than a broken one.
 */
const POST_URL_BUILDERS: Record<Platform, (externalId: string) => string | null> = {
  youtube: (id) => `https://www.youtube.com/shorts/${id}`,
  // TikTok deliberately has NO link. We upload to the inbox, so what we store is a
  // publish_id, not a video id — `/@me/video/<publish_id>` was a dead page. An
  // inbox draft has no public URL at all: it arrives as a NOTIFICATION in the
  // TikTok mobile app's Inbox tab (not in Drafts) and only gets a URL once the
  // owner finishes posting it there.
  tiktok: () => null,
  facebook: (id) => `https://www.facebook.com/reel/${id}`,
  // Snapchat's Spotlight API returns an opaque spotlight_id, not a slug that maps
  // to a public /spotlight/<id> web URL — so there's no reliable link to show.
  snapchat: () => null,
  // Instagram's media_publish returns an opaque media id (not the /reel/<shortcode>
  // slug), so there's no reliable public URL without an extra Graph lookup.
  instagram: () => null,
}

/**
 * The public URL for a published post, or null when the platform does not expose
 * one (or the post has no external id yet).
 */
export function postUrlFor(platform: Platform, externalId: string | null | undefined): string | null {
  if (!externalId) return null
  return POST_URL_BUILDERS[platform]?.(externalId) ?? null
}

/** True when this platform can ever produce a public link. Use it to decide whether to render one. */
export function platformHasPublicUrl(platform: Platform): boolean {
  return POST_URL_BUILDERS[platform]('probe') !== null
}
