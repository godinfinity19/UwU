/**
 * ── The four Contabo secrets ─────────────────────────────────────────────────
 *
 * The Worker secrets the Contabo adapter signs in with, each beside the name
 * Contabo's API documentation gives the value it holds (api.contabo.com,
 * "Getting started": ClientId, ClientSecret, API User, API Password — the API
 * password is a separate one, set in Contabo's Customer Control Panel).
 *
 * One list for the two places that need it: `lib/env.ts` reads the secrets,
 * and the settings card shows where each value goes. No imports, so the card —
 * a client component — can take it without shipping zod or anything that reads
 * `process.env`.
 */

export const CONTABO_SECRETS = [
  { name: 'CONTABO_CLIENT_ID', contaboLabel: 'ClientId' },
  { name: 'CONTABO_CLIENT_SECRET', contaboLabel: 'ClientSecret' },
  { name: 'CONTABO_API_USER', contaboLabel: 'API User' },
  { name: 'CONTABO_API_PASSWORD', contaboLabel: 'API Password' },
] as const

export type ContaboSecretName = (typeof CONTABO_SECRETS)[number]['name']

export const CONTABO_SECRET_NAMES: readonly ContaboSecretName[] = CONTABO_SECRETS.map((secret) => secret.name)
