/**
 * ── The four Contabo secrets ─────────────────────────────────────────────────
 *
 * The Worker secrets the Contabo adapter signs in with. Contabo's API
 * documentation (api.contabo.com, "Getting started") calls the values
 * ClientId, ClientSecret, API User and API Password — the API password is a
 * separate one, set in Contabo's Customer Control Panel.
 *
 * Read by `lib/env.ts` on the server. No screen lists them: where each value
 * goes is in the owner's runbook (`docs/OWNER_TASKS.md` د-١٨), and the
 * platform page only answers which ones are missing (ADR-087).
 */

export const CONTABO_SECRET_NAMES = ['CONTABO_CLIENT_ID', 'CONTABO_CLIENT_SECRET', 'CONTABO_API_USER', 'CONTABO_API_PASSWORD'] as const

export type ContaboSecretName = (typeof CONTABO_SECRET_NAMES)[number]
