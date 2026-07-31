import { z } from 'zod'

/**
 * Environment access, validated at the boundary (Constitution §5 / §A1).
 * We validate lazily (at call time) so a missing var produces a clear runtime
 * error instead of crashing the build. Never read `process.env` elsewhere.
 */

const clientSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
})

const serviceSchema = z.object({
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
})

/** True when the public Supabase vars are present (used to degrade gracefully). */
export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  )
}

export function getClientEnv(): z.infer<typeof clientSchema> {
  const parsed = clientSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  })
  if (!parsed.success) {
    throw new Error(
      'Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and ' +
        'NEXT_PUBLIC_SUPABASE_ANON_KEY in app/.env.local (see .env.example).',
    )
  }
  return parsed.data
}

/** Server-only. Never expose the service-role key to the client. */
export function getServiceRoleKey(): string {
  const parsed = serviceSchema.safeParse({
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  })
  if (!parsed.success) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is missing (server-only, see .env.example).')
  }
  return parsed.data.SUPABASE_SERVICE_ROLE_KEY
}

/** Supabase Storage bucket for clip media — single source of truth (must match
 *  the media-worker's STORAGE_BUCKET). Defaults to 'clips'. */
export function getStorageBucket(): string {
  return process.env.STORAGE_BUCKET || 'clips'
}

/** Cloudflare R2 clip storage — the preferred backend (S3-compatible, large-file
 *  friendly, free egress). Server-only. Must mirror the media-worker's R2_* env. */
export type R2Config = {
  accountId: string
  accessKeyId: string
  secretAccessKey: string
  bucket: string
  endpoint: string
  region: 'auto'
}

const r2Schema = z.object({
  R2_ACCOUNT_ID: z.string().min(1),
  R2_ACCESS_KEY_ID: z.string().min(1),
  R2_SECRET_ACCESS_KEY: z.string().min(1),
  R2_BUCKET: z.string().min(1),
})

/** Returns the R2 config when fully set, else null (so storage falls back to Supabase). */
export function getR2Config(): R2Config | null {
  const parsed = r2Schema.safeParse({
    R2_ACCOUNT_ID: process.env.R2_ACCOUNT_ID,
    R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY,
    R2_BUCKET: process.env.R2_BUCKET,
  })
  if (!parsed.success) return null
  const d = parsed.data
  return {
    accountId: d.R2_ACCOUNT_ID,
    accessKeyId: d.R2_ACCESS_KEY_ID,
    secretAccessKey: d.R2_SECRET_ACCESS_KEY,
    bucket: d.R2_BUCKET,
    endpoint: `https://${d.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    region: 'auto',
  }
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
