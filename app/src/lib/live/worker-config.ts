/**
 * The Worker entry's own configuration (Constitution A1), read from its
 * bindings and checked on every live request. No zod: this entry is bundled
 * apart from Next's handler and would carry a second copy of it.
 */

export type LiveConfig = {
  /** the vault key (`TOKEN_ENCRYPTION_KEY`) the ticket's signing key is derived from */
  secret: Uint8Array
  /** the one page a live socket may come from */
  allowedOrigin: string
}

const KEY_BYTES = 32

function decodeKey(raw: unknown): Uint8Array | null {
  if (typeof raw !== 'string') return null
  const text = raw.trim().replace(/-/g, '+').replace(/_/g, '/')
  if (!text) return null
  try {
    const bytes = Uint8Array.from(atob(text), (char) => char.charCodeAt(0))
    return bytes.length === KEY_BYTES ? bytes : null
  } catch {
    // not base64
    return null
  }
}

/**
 * The vault key alone; null when missing or malformed.
 * Takes any object: a secret is in the generated `Env` only where `wrangler types` found a local
 * env file, so on CI `Env` has no such key and a typed parameter fails the build (ISSUES ME-58).
 */
export function readVaultKey(env: object): Uint8Array | null {
  return decodeKey('TOKEN_ENCRYPTION_KEY' in env ? env.TOKEN_ENCRYPTION_KEY : undefined)
}

/**
 * The vault key the Worker's own calls into the app are signed with. Without one no minute runs and no queued message
 * is moved, so it stops there: what a handler throws reaches the error tracker, and the queue keeps its messages.
 */
export function requireVaultKey(env: object): Uint8Array {
  const secret = readVaultKey(env)
  if (!secret) throw new Error('TOKEN_ENCRYPTION_KEY is missing or malformed on this Worker: the minute and the queue cannot run')
  return secret
}

/** The vault key and the dashboard's origin; null when the key is missing or malformed. */
export function readLiveConfig(
  env: { TOKEN_ENCRYPTION_KEY?: unknown; DASHBOARD_URL?: unknown },
  requestUrl: string,
): LiveConfig | null {
  const secret = readVaultKey(env)
  if (!secret) return null
  const dashboard = typeof env.DASHBOARD_URL === 'string' ? env.DASHBOARD_URL.trim() : ''
  // unset means one host (localhost, `wrangler dev`): the page and the socket share the request's origin
  return { secret, allowedOrigin: new URL(dashboard || requestUrl).origin }
}
