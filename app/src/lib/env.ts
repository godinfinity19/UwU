import { z } from 'zod'

import { CONTABO_SECRET_NAMES, type ContaboSecretName } from '@/lib/contabo/secrets'
import type { DatabaseHome } from '@/lib/database/door'
import { readPhase, type DatabasePhase } from '@/lib/database/phase'
import { EDITOR_KEY_NAME } from '@/lib/editor/names'
import { META_LOGIN_CONFIG_NAME, META_REQUIRED_NAMES, type MetaRequiredName } from '@/lib/meta/names'
import { PINTEREST_REQUIRED_NAMES } from '@/lib/pinterest/names'
import { SNAPCHAT_REQUIRED_NAMES } from '@/lib/snapchat/names'
import { TIKTOK_REQUIRED_NAMES } from '@/lib/tiktok/names'
import { VIMEO_REQUIRED_NAMES } from '@/lib/vimeo/names'
import { X_REQUIRED_NAMES } from '@/lib/x/names'
import { YOUTUBE_REQUIRED_NAMES } from '@/lib/youtube/names'

/**
 * Environment access, validated at the boundary (Constitution §5 / §A1).
 * We validate lazily (at call time) so a missing var produces a clear runtime
 * error instead of crashing the build. Never read `process.env` elsewhere.
 */

/* ── the database: Supabase's, or our own (chosen while it runs) ──────────── */

const supabaseSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
})

/** An address of this machine or of a neighbour on its private network, where `http:` carries nothing in the open. */
const isPrivateName = (host: string): boolean =>
  host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || (!host.includes('.') && !host.startsWith('['))

/** An origin and nothing more: https, or http to a private name. */
function originOfDatabase(address: string): string | null {
  if (!URL.canParse(address)) return null
  const url = new URL(address)
  const safe = url.protocol === 'https:' || (url.protocol === 'http:' && isPrivateName(url.hostname))
  const bare = url.username === '' && url.password === '' && url.pathname === '/' && url.search === '' && url.hash === ''
  return safe && bare ? url.origin : null
}

const ownDatabaseSchema = z.strictObject({
  url: z.string().transform((address, context) => {
    const origin = originOfDatabase(address)
    if (origin) return origin
    context.addIssue({ code: 'custom', message: 'not an address a database may be reached at' })
    return z.NEVER
  }),
  anonKey: z.string().min(1),
  serviceKey: z.string().min(1),
  doorKey: z.string().min(1).optional(),
})

/** Our own database whatever the phase: `OWN_DATABASE`, one line of JSON, null when it is unset or unusable. Its value is never in an error or a log. */
export function findOwnDatabase(): DatabaseHome | null {
  let value: unknown
  try {
    value = JSON.parse(process.env.OWN_DATABASE ?? '')
  } catch {
    return null
  }
  return ownDatabaseSchema.safeParse(value).data ?? null
}

function supabaseDatabase(): DatabaseHome | null {
  const parsed = supabaseSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  })
  if (!parsed.success) return null
  return {
    url: parsed.data.NEXT_PUBLIC_SUPABASE_URL,
    anonKey: parsed.data.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY || null,
  }
}

/** `DATABASE_PHASE` as this process reads it (`lib/database/phase.ts`); the Worker's gate tells of a word it cannot. */
export function databasePhase(): DatabasePhase {
  return readPhase(process.env.DATABASE_PHASE)
}

/**
 * The database of the phase: Supabase's in `supabase`, our own in `moving` (the paused product asks nothing of it but
 * its health) and in `own`. Null when that one is not configured; never the other one in its place. Server-only.
 */
export function findDatabaseHome(): DatabaseHome | null {
  return databasePhase() === 'supabase' ? supabaseDatabase() : findOwnDatabase()
}

export function databaseHome(): DatabaseHome {
  const home = findDatabaseHome()
  if (!home) {
    throw new Error(
      'Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY, or OWN_DATABASE ' +
        'for the database phase that uses our own (see .env.example).',
    )
  }
  return home
}

/** True when the phase's database is configured (used to degrade gracefully). */
export function isSupabaseConfigured(): boolean {
  return findDatabaseHome() !== null
}

/** Server-only. Never expose the service-role key to the client. */
export function getServiceRoleKey(): string {
  const { serviceKey } = databaseHome()
  if (!serviceKey) throw new Error('SUPABASE_SERVICE_ROLE_KEY is missing (server-only, see .env.example).')
  return serviceKey
}

function parseKey(raw: string | undefined, name: string): Buffer {
  const key = Buffer.from(raw ?? '', 'base64')
  if (key.length !== 32) {
    throw new Error(`${name} must decode to 32 bytes (base64).`)
  }
  return key
}

/**
 * The ACTIVE 32-byte key — everything new is encrypted with this one.
 * Server-only, AES-256-GCM (see `lib/crypto/encryption.ts`).
 */
export function getEncryptionKey(): Buffer {
  if (!process.env.TOKEN_ENCRYPTION_KEY) {
    throw new Error('TOKEN_ENCRYPTION_KEY is missing (server-only, see .env.example).')
  }
  return parseKey(process.env.TOKEN_ENCRYPTION_KEY, 'TOKEN_ENCRYPTION_KEY')
}

/**
 * The RETIRING key — set only while a rotation is in flight, and never used to
 * encrypt anything.
 *
 * ## Why a second key has to exist at all
 *
 * A single key has no way out. If it leaks, the only remedy is to re-enter every
 * secret by hand — every platform token, every API key — because nothing on disk
 * can be read without it. Rotation is the way out, and rotation is impossible
 * while exactly one key may exist at a time: the old ciphertext has to stay
 * readable long enough to be rewritten under the new key.
 *
 * So the window is deliberate and it is meant to be SHORT: set this to the old
 * key, deploy, run the rotation, then delete it. Leaving it set indefinitely
 * quietly doubles the number of keys that can decrypt your vault, which is the
 * opposite of the point.
 */
export function getPreviousEncryptionKey(): Buffer | null {
  const raw = process.env.TOKEN_ENCRYPTION_KEY_PREVIOUS?.trim()
  if (!raw) return null
  return parseKey(raw, 'TOKEN_ENCRYPTION_KEY_PREVIOUS')
}

/* ── deployment shape: hosts and cookies ──────────────────────────────────── */

const trimUrl = (value: string | undefined): string => value?.trim().replace(/\/+$/, '') ?? ''

/**
 * The two public origins, raw. Both are OPTIONAL by design: unset means "one
 * host, relative URLs", which is how `localhost:3000` works with no env at all.
 * `lib/urls.ts` is the reader everything else goes through; this is the only
 * place the variables are spelled.
 */
export function publicOrigins(): { app: string; dashboard: string } {
  return { app: trimUrl(process.env.APP_URL), dashboard: trimUrl(process.env.DASHBOARD_URL) }
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === 'production'
}

/**
 * The Domain every zone-wide cookie shares (the Supabase session, the active
 * org). `undefined` in local dev on purpose: a `.uwumat9.com` cookie cannot be
 * set from localhost, and every local login would fail silently.
 */
export function cookieDomain(): string | undefined {
  return process.env.COOKIE_DOMAIN?.trim() || undefined
}

/**
 * Attributes that MUST agree between every writer of a zone-wide cookie. If the
 * middleware refreshes the session under a different Domain than the server
 * client reads, the session refreshes into a cookie nobody can see — which is
 * why these were five hand-copied blocks before, and are one function now
 * (ISSUES `SEC-5`).
 */
export function zoneCookieOptions(): {
  domain: string | undefined
  sameSite: 'lax'
  secure: boolean
  path: '/'
} {
  return { domain: cookieDomain(), sameSite: 'lax', secure: isProduction(), path: '/' }
}

/**
 * The commit this bundle was built from. `deploy.yml` passes `GITHUB_SHA` as
 * `NEXT_PUBLIC_BUILD_SHA`, Next inlines it at build time, and `/api/health`
 * reports it — so a smoke test can prove WHICH build is live, not only that
 * one answers. Null on a local build.
 */
export function buildSha(): string | null {
  return process.env.NEXT_PUBLIC_BUILD_SHA?.trim() || null
}

/**
 * The error tracker's DSN and this deployment's name for itself (ADR-130), raw:
 * `lib/observability/error-reporting.ts` decides whether they are usable. The
 * Worker vars `SENTRY_DSN` and `SENTRY_ENVIRONMENT`; an unset DSN means no
 * reporting. The release is the commit the bundle was built from.
 */
export function errorReportingSettings(): { dsn: string | undefined; environment: string | undefined; release: string | null } {
  return { dsn: process.env.SENTRY_DSN, environment: process.env.SENTRY_ENVIRONMENT, release: buildSha() }
}

const userIdSchema = z.string().uuid()

/**
 * Parse an allowlist of Supabase user ids — comma- or space-separated. An entry
 * that is not a UUID is dropped rather than trusted, so a typo can only ever
 * shrink the list. Exported for its tests; read the list through
 * `platformAdminIds()`.
 */
export function parseUserIds(raw: string | undefined): ReadonlySet<string> {
  const ids = (raw ?? '')
    .split(/[\s,]+/)
    .map((value) => value.trim().toLowerCase())
    .filter((value) => userIdSchema.safeParse(value).success)
  return new Set(ids)
}

/**
 * The people who operate the INSTALLATION rather than an organization in it —
 * `PLATFORM_ADMIN_USER_IDS`, a Worker secret holding Supabase user ids.
 *
 * Every signup owns an organization, so "owner" says nothing about who may run
 * an operation that touches every tenant (ISSUES `SEC-40`). Ids, not emails:
 * an id exists only for an account that already exists, while an allowlisted
 * email nobody has registered yet could be claimed by whoever signs up first.
 * Unset means nobody — fail closed.
 */
export function platformAdminIds(): ReadonlySet<string> {
  return parseUserIds(process.env.PLATFORM_ADMIN_USER_IDS)
}

/**
 * `DOOR_TRIALS`: which way of adding a video is open for which workspace before it opens for everyone, as
 * `<way>:<workspace id>` pairs, comma- or space-separated. Unset means no trial. Whoever reads it compares both parts
 * whole (`content-repost/door-trials.ts`), so a typo opens nothing.
 */
export function doorTrials(): ReadonlyArray<{ readonly door: string; readonly orgId: string }> {
  return (process.env.DOOR_TRIALS ?? '')
    .split(/[\s,]+/)
    .map((pair) => pair.toLowerCase().split(':'))
    .flatMap(([door, orgId]) => (door && orgId ? [{ door, orgId }] : []))
}

/**
 * The design preview route (`/design-preview/*`) renders the dashboard on
 * fixture data with no session. It is a development tool and exists only
 * where this is set at runtime; the production Worker never sets it.
 */
export function isDesignPreviewEnabled(): boolean {
  return process.env.UWU_DESIGN_PREVIEW === '1'
}

/* ── the hosting provider (ADR-081) ───────────────────────────────────────── */

export type ContaboSettings =
  | { ok: true; credentials: { clientId: string; clientSecret: string; apiUser: string; apiPassword: string } }
  | { ok: false; missing: readonly string[] }

/**
 * Contabo's API credentials (`lib/contabo/secrets.ts` names them), all four or
 * none. A partial set names what is missing rather than failing later at
 * Contabo with an answer that says less. Server-only; nothing reads these but
 * the hosting adapter's caller.
 */
export function contaboSettings(): ContaboSettings {
  const read = (name: ContaboSecretName): string => process.env[name]?.trim() ?? ''
  const missing = CONTABO_SECRET_NAMES.filter((name) => !read(name))
  if (missing.length > 0) return { ok: false, missing }
  return {
    ok: true,
    credentials: {
      clientId: read('CONTABO_CLIENT_ID'),
      clientSecret: read('CONTABO_CLIENT_SECRET'),
      apiUser: read('CONTABO_API_USER'),
      apiPassword: read('CONTABO_API_PASSWORD'),
    },
  }
}

/* ── Rust Ops' hosting command (ADR-190) ──────────────────────────────────── */

/**
 * Rust Ops' public key for the hosting door, `OPS_COMMAND_KEY`: Ed25519's 32 bytes in base64url, a Worker secret the
 * owner sets. Null while it is unset or empty, which keeps the door closed; `lib/ops/signature.ts` reads the text.
 */
export function opsCommandKey(): string | null {
  return process.env.OPS_COMMAND_KEY?.trim() || null
}

/**
 * Whether the doors that start work on a managed server take its lease first (ADR-199), `OPS_START_FENCE`: off unless
 * it is `1`, since the leases live in migration 0043 and mean something only once Rust Ops runs. A step that tells
 * Rust Ops a server's intake is frozen reads this switch too: with the fence off no door has stopped.
 */
export function isStartFenceOn(): boolean {
  return process.env.OPS_START_FENCE === '1'
}

/**
 * Whether the door a managed server's agent asks at is open (ADR-206), `OPS_AGENT_DOOR`: a 404 unless it is `1`, since
 * the hosts it knows live in migration 0047. An order of a server reads this switch too: a host is prepared to ask only
 * while somebody would answer it.
 */
export function isAgentDoorOpen(): boolean {
  return process.env.OPS_AGENT_DOOR === '1'
}

/**
 * Whether the door a consumer calls a Vault function at is open, `VAULT_CALL_DOOR`: a 404 unless it is `1`, since the
 * consumers, their grants and their calls live in migration 0055.
 */
export function isVaultDoorOpen(): boolean {
  return process.env.VAULT_CALL_DOOR === '1'
}

/**
 * The release signer's public key, `OPS_RELEASE_KEY`: Ed25519's 32 bytes in base64url, as `uwu-ops public-key` prints
 * it. A server's first boot carries it to its host, which applies no release signed by another; the signing half never
 * comes near the Worker. Null while it is unset or empty: a host prepared then applies no release until it is prepared
 * again. `lib/ops/first-boot.ts` reads the text.
 */
export function opsReleaseKey(): string | null {
  return process.env.OPS_RELEASE_KEY?.trim() || null
}

/**
 * Who may read the company's private images, `OPS_REGISTRY_READER` (ISSUES `W-221`): a registry, a user of it and a
 * token that can read and nothing else, one space between them; a Worker secret the owner sets. A server's first boot
 * carries it to its host, for Root alone. Null while it is unset or empty: a host prepared then brings public images
 * only, until it is prepared again. `lib/ops/first-boot.ts` reads the text.
 */
export function opsRegistryReader(): string | null {
  return process.env.OPS_REGISTRY_READER?.trim() || null
}

/**
 * Whether the hosting door sends a reinstall (ADR-209), `OPS_REINSTALL`: it wipes a customer's server for good, so none
 * is sent unless it is `1`. What became of one already sent may be asked either way.
 */
export function isReinstallOn(): boolean {
  return process.env.OPS_REINSTALL === '1'
}

/**
 * The agent's program this build carries, named by its SHA-256 (ADR-208), or null in a build made without one. Nobody
 * sets it: `next.config.mjs` writes `AGENT_PROGRAM` into the build from what `npm run agent:build` left in `public/`.
 */
export function agentProgram(): string | null {
  const digest = process.env.AGENT_PROGRAM ?? ''
  return /^[0-9a-f]{64}$/.test(digest) ? digest : null
}

/**
 * Whether posts to X are held to the installation's own limits (`lib/publishing/x-allowance.ts`), `X_POST_LIMITS`: off
 * unless it is `1`. X bills every post to the installation, so it is switched on before X's credits are (ISSUES `W-105`).
 */
export function areXPostsLimited(): boolean {
  return process.env.X_POST_LIMITS === '1'
}

/* ── rights (ADR-184, ADR-189) ────────────────────────────────────────────── */

/**
 * Whether a grant may come from the test source, `ALLOW_TEST_GRANTS`: refused unless it is `1`, since such a grant gives
 * a product nobody paid for. An installation that sells never sets it.
 */
export function areTestGrantsAllowed(): boolean {
  return process.env.ALLOW_TEST_GRANTS === '1'
}

/* ── the Meta app publishing goes through (ADR-108) ───────────────────────── */

export type MetaSettings =
  | { ok: true; appId: string; appSecret: string; loginConfigId: string | null }
  | { ok: false; missing: readonly string[] }

/** Meta's app ids and configuration ids are numbers written as text. */
const META_NUMERIC_ID = /^[0-9]{5,25}$/

/**
 * The Meta app's id and secret, both or neither, and its Facebook Login for
 * Business configuration when one is set (`lib/meta/names.ts`). An id that is
 * not a number is reported missing rather than sent to Meta. Server-only.
 */
export function metaSettings(): MetaSettings {
  const read = (name: string): string => process.env[name]?.trim() ?? ''
  const usable = (name: MetaRequiredName): boolean => (name === 'META_APP_ID' ? META_NUMERIC_ID.test(read(name)) : read(name) !== '')
  const missing = META_REQUIRED_NAMES.filter((name) => !usable(name))
  if (missing.length > 0) return { ok: false, missing }
  const config = read(META_LOGIN_CONFIG_NAME)
  return {
    ok: true,
    appId: read('META_APP_ID'),
    appSecret: read('META_APP_SECRET'),
    loginConfigId: META_NUMERIC_ID.test(config) ? config : null,
  }
}

/* ── the Google and TikTok apps publishing goes through (ADR-118) ─────────── */

/** An OAuth client's id and secret, both or neither: Google's for YouTube, TikTok's client key and secret. */
export type OAuthAppSettings = { ok: true; clientId: string; clientSecret: string } | { ok: false; missing: readonly string[] }

function oauthApp(names: readonly [string, string]): OAuthAppSettings {
  const read = (name: string): string => process.env[name]?.trim() ?? ''
  const missing = names.filter((name) => read(name) === '')
  if (missing.length > 0) return { ok: false, missing }
  return { ok: true, clientId: read(names[0]), clientSecret: read(names[1]) }
}

/** The Google OAuth client a person connects a YouTube channel through (`lib/youtube/names.ts`). Server-only. */
export function youtubeSettings(): OAuthAppSettings {
  return oauthApp(YOUTUBE_REQUIRED_NAMES)
}

/** The TikTok app a person connects a TikTok account through (`lib/tiktok/names.ts`). Server-only. */
export function tiktokSettings(): OAuthAppSettings {
  return oauthApp(TIKTOK_REQUIRED_NAMES)
}

/** The Snap OAuth app a person connects a Snapchat public profile through (`lib/snapchat/names.ts`). Server-only. */
export function snapchatSettings(): OAuthAppSettings {
  return oauthApp(SNAPCHAT_REQUIRED_NAMES)
}

/** The X app a person connects an X account through (`lib/x/names.ts`). Server-only. */
export function xSettings(): OAuthAppSettings {
  return oauthApp(X_REQUIRED_NAMES)
}

/** The Pinterest app a person connects a Pinterest account through (`lib/pinterest/names.ts`). Server-only. */
export function pinterestSettings(): OAuthAppSettings {
  return oauthApp(PINTEREST_REQUIRED_NAMES)
}

/** The Vimeo app a person connects a Vimeo account through (`lib/vimeo/names.ts`). Server-only. */
export function vimeoSettings(): OAuthAppSettings {
  return oauthApp(VIMEO_REQUIRED_NAMES)
}

/* ── the model in the editor's seat (ADR-150) ─────────────────────────────── */

/** A key as Google hands one out: letters, digits, the dash, the underscore and the dot, with no space. */
const EDITOR_KEY_SHAPE = /^[A-Za-z0-9._-]{20,200}$/

/**
 * The platform's own key for the model in the editor's seat (`lib/editor/names.ts`), or null when it is not set or is
 * not shaped like a key: a value that is not a key is never sent in a header. Server-only.
 */
export function editorModelKey(): string | null {
  const key = process.env[EDITOR_KEY_NAME]?.trim() ?? ''
  return EDITOR_KEY_SHAPE.test(key) ? key : null
}

/* ── the cache of the dashboard's summary (our own server only) ───────────── */

export type StatusCacheSettings = { host: string; port: number; username: string; password: string }

/**
 * Redis, when this installation keeps the dashboard's summary there: `STATUS_CACHE_URL`, `redis://<user>@<host>:<port>`,
 * and `REDIS_PASSWORD`. Null when either is unset or the address says anything more: then there is no cache. The
 * adapter opens its connection outside the outbound guard, so the address is this setting and nothing else.
 */
export function statusCacheSettings(): StatusCacheSettings | null {
  const address = process.env.STATUS_CACHE_URL?.trim() ?? ''
  const password = process.env.REDIS_PASSWORD ?? ''
  if (!password || !URL.canParse(address)) return null
  const url = new URL(address)
  const isBare = url.password === '' && url.pathname === '' && url.search === '' && url.hash === ''
  if (url.protocol !== 'redis:' || !url.username || !url.hostname || !url.port || !isBare) return null
  return { host: url.hostname, port: Number(url.port), username: decodeURIComponent(url.username), password }
}

/* ── the one-time hand-over to our own server (goes with `platform/handover/`) ── */

/** What the named settings hold, exactly as they were set: nothing is trimmed, parsed or filled in. */
export function settingValues<Name extends string>(names: readonly Name[]): Partial<Record<Name, string>> {
  return Object.fromEntries(names.map((name) => [name, process.env[name]])) as Partial<Record<Name, string>>
}
