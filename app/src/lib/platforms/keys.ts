import type { SecretKey } from '@/lib/secrets'
import type { PlatformId } from './types'

/**
 * Which vault keys belong to which platform, and in which of two roles.
 *
 * ## The bug this exists to make impossible
 *
 * `disconnectPlatform` used to delete `PLATFORM_REGISTRY[id].fields`, which for
 * an OAuth platform is the App credentials — the developer's Client Key and
 * Secret. It never touched `tiktok_access_token`, which is the ONE key
 * `getPlatformStatuses` reads to decide "connected". So pressing «قطع الاتصال»
 * on TikTok deleted the app registration, left the token in place, and the card
 * went on saying «متصل» while sign-in became impossible. Three separate symptoms
 * ("it still says connected", "the button does nothing", "disconnect does
 * nothing") from one wrong list.
 *
 * So the two roles are named, once, here:
 *
 *   APP_KEYS        — the developer's registration of OUR app with the platform.
 *                     Entered once, survives a disconnect. Deleting it is not
 *                     "log me out", it is "forget my developer account", and no
 *                     button on this product means that.
 *   CONNECTION_KEYS — the link to a specific account: tokens, identities and
 *                     anything derived from them. This is what a disconnect
 *                     removes, all of it, or the state it leaves behind is a
 *                     lie in one direction or the other.
 *
 * `status.ts` reads the same tables, so "what makes this connected" and "what a
 * disconnect removes" can no longer disagree — which is the whole class of bug.
 *
 * ## Why literals rather than `SECRET_KEYS.x`
 *
 * A **type-only** import keeps this module client-safe: `@/lib/secrets` pulls the
 * service-role client and the crypto module, so importing its values would drag
 * server code into any component that asks "is this an app key or a connection
 * key" — which the connect flow has to ask to decide which fields to show. The
 * literals are still checked against the `SecretKey` union at compile time, so a
 * typo cannot survive `tsc`. Same pattern, same reason, as `registry.ts`.
 */

/** Our app's registration with the platform. Set once; a disconnect keeps it. */
export const APP_KEYS: Partial<Record<PlatformId, SecretKey[]>> = {
  youtube: ['youtube_oauth_client_id', 'youtube_oauth_client_secret'],
  facebook: ['meta_app_id', 'meta_app_secret'],
  /* Instagram authenticates through the SAME Meta app (ADR-030 Path A). Listed
     so the drawer can report it, NOT so a disconnect can delete it — those keys
     belong to Facebook and deleting them here would break both platforms. */
  instagram: ['meta_app_id', 'meta_app_secret'],
  tiktok: ['tiktok_client_key', 'tiktok_client_secret'],
  snapchat: ['snapchat_client_id', 'snapchat_client_secret'],
}

/**
 * The keys that ARE the connection to an account.
 *
 * Every one of these is removed by a disconnect, in this exact grouping:
 *
 *  · **facebook** carries Instagram's keys too, because Instagram has no login
 *    of its own — its credential IS the Facebook Page token. Disconnecting
 *    Facebook while leaving `instagram_business_id` behind would leave Instagram
 *    reporting a state it cannot act on.
 *  · **instagram** carries only its OWN keys, for the mirror-image reason: the
 *    Page token belongs to Facebook, and disconnecting Instagram must never take
 *    Facebook down with it.
 *  · `meta_pending_user_token` is the half-finished multi-Page selection. It is
 *    a live credential parked mid-flow, so it goes with everything else.
 */
export const CONNECTION_KEYS: Record<PlatformId, SecretKey[]> = {
  youtube: ['youtube_oauth_access_token', 'youtube_data_api_key', 'youtube_channel_id'],
  facebook: [
    'facebook_page_token',
    'facebook_page_id',
    'meta_pending_user_token',
    'instagram_business_id',
    'instagram_access_token',
  ],
  instagram: ['instagram_business_id', 'instagram_access_token'],
  threads: ['threads_user_id', 'threads_access_token'],
  tiktok: ['tiktok_access_token'],
  snapchat: ['snapchat_access_token'],
}

/**
 * The single key whose presence means "this platform is connected".
 *
 * Hardcoded rather than imported from `OAUTH_PROVIDERS`, which pulls server-only
 * network code (`resilient-fetch` → `node:dns`) and would make this module
 * unusable from a client component. Typed against `SecretKey`, so a typo cannot
 * compile. Threads is absent on purpose — it has no OAuth and is judged by its
 * required fields instead.
 */
export const OAUTH_TOKEN_KEY: Partial<Record<PlatformId, SecretKey>> = {
  tiktok: 'tiktok_access_token',
  youtube: 'youtube_oauth_access_token',
  facebook: 'facebook_page_token',
  /* Instagram's credential IS the Facebook Page token (ADR-030 Path A). Reading
     the same key is what makes "Instagram is connected" mean the same thing
     here, in the publish path and on the overview. */
  instagram: 'facebook_page_token',
  snapchat: 'snapchat_access_token',
}

/**
 * What each platform needs, PER CAPABILITY — and why one boolean was a lie.
 *
 * ## The contradiction this removes
 *
 * YouTube's card said «متصل», the drawer opened with a green "connected
 * successfully" banner, and directly underneath it a red one: «اربط يوتيوب
 * أولًا — مفتاح API ومعرف القناة». Both were correct. They were answering
 * different questions, and the product only had one word for both:
 *
 *   · The OAuth token was present → the PUBLISH path works.
 *   · The Data API key and channel id were absent → the INSIGHTS adapter has
 *     nothing to call with.
 *
 * "Connected" is not a property of a platform. It is a property of a platform
 * AND a thing you want to do with it, and the two do not arrive together —
 * YouTube's publishing comes from a sign-in and its reading comes from a
 * hand-entered key, which is Google's design, not ours.
 *
 * So the vault is asked twice, and every surface says which one it means. A
 * card that can publish but not measure now says exactly that instead of
 * claiming a connection and then failing at the first request.
 *
 * Instagram's row is the clearest case for the shape: its publish credential is
 * Facebook's Page token plus its own business id, and it has no insights
 * adapter at all — a fact no single "connected" flag could ever have carried.
 */
export const CAPABILITY_KEYS: Record<
  PlatformId,
  { publish: SecretKey[]; insights: SecretKey[] }
> = {
  youtube: {
    publish: ['youtube_oauth_access_token'],
    insights: ['youtube_data_api_key', 'youtube_channel_id'],
  },
  facebook: {
    publish: ['facebook_page_token', 'facebook_page_id'],
    insights: ['facebook_page_token', 'facebook_page_id'],
  },
  /* Path A (ADR-030): publishes with Facebook's Page token against its own
     business id. No insights adapter exists for it. */
  instagram: { publish: ['facebook_page_token', 'instagram_business_id'], insights: [] },
  threads: { publish: ['threads_user_id', 'threads_access_token'], insights: [] },
  tiktok: { publish: ['tiktok_access_token'], insights: [] },
  snapchat: { publish: ['snapchat_access_token'], insights: [] },
}

/**
 * The credential fields a MANUAL connect should show for a platform.
 *
 * The registry lists every field a platform owns, and for an OAuth platform that
 * list is mostly the App registration — TikTok's two "fields" are its Client Key
 * and Secret, which connect no account at all. Showing them behind a door
 * labelled «الربط اليدوي» promises something the platform does not offer.
 *
 * A platform with an empty result here has NO manual door, and the connect flow
 * skips straight to the automatic one rather than opening an empty room.
 */
export function manualFieldKeys(id: PlatformId, fieldKeys: string[]): string[] {
  const app = new Set<string>(APP_KEYS[id] ?? [])
  return fieldKeys.filter((key) => !app.has(key))
}
