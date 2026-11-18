/**
 * ── The TikTok app's settings ────────────────────────────────────────────────
 *
 * The app a person signs in to TikTok through (ADR-118): its client key and its client secret, both Worker secrets
 * the owner sets himself (`docs/OWNER_TASKS.md`). Read by `lib/env.ts` on the server. No screen shows a value: an
 * action that finds one missing says publishing to TikTok is not set up, and the server's log names it (ADR-087).
 */

export const TIKTOK_REQUIRED_NAMES = ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET'] as const

export type TikTokRequiredName = (typeof TIKTOK_REQUIRED_NAMES)[number]
