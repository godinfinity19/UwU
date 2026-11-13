/**
 * ── The Meta app's settings ──────────────────────────────────────────────────
 *
 * The app the product publishes through (ADR-107). Its id and its secret are
 * required; its Facebook Login for Business configuration is optional (without
 * one, the sign-in dialog asks for the permissions itself). The id and the
 * configuration are plain variables in the Wrangler file; the secret is a
 * Worker secret the owner sets himself (`docs/OWNER_TASKS.md`).
 *
 * Read by `lib/env.ts` on the server. No screen shows a value: the platform
 * page only answers which ones are missing (ADR-087).
 */

export const META_REQUIRED_NAMES = ['META_APP_ID', 'META_APP_SECRET'] as const

export type MetaRequiredName = (typeof META_REQUIRED_NAMES)[number]

/** The Facebook Login for Business configuration the dialog is opened with, when the app has one. */
export const META_LOGIN_CONFIG_NAME = 'META_LOGIN_CONFIG_ID'
