/**
 * ── The Google app's settings, for publishing to YouTube ─────────────────────
 *
 * The OAuth client a person signs in to Google through (ADR-118): its id and its secret, both Worker secrets the
 * owner sets himself (`docs/OWNER_TASKS.md` د-٤٣). Read by `lib/env.ts` on the server. No screen shows a value: an
 * action that finds one missing says publishing to YouTube is not set up, and the server's log names it (ADR-087).
 */

export const YOUTUBE_REQUIRED_NAMES = ['YOUTUBE_OAUTH_CLIENT_ID', 'YOUTUBE_OAUTH_CLIENT_SECRET'] as const

export type YouTubeRequiredName = (typeof YOUTUBE_REQUIRED_NAMES)[number]
