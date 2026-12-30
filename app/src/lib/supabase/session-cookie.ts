import { DASHBOARD_COOKIE } from '@/lib/auth/dashboard-cookies'

/**
 * The session cookie's name. `@supabase/ssr` would name it from the first label of the database's address, so a new
 * address would sign everyone out. The parts of a long value (`.0`, `.1`) and the PKCE verifier (`-code-verifier`)
 * follow it, since it is the client's storage key.
 */
export const SESSION_COOKIE_NAME = '__Host-uwu_session'

/** What both writers of the session, the middleware and the server client, hand the auth library: one name, one host. */
export const SESSION_COOKIE_OPTIONS = { ...DASHBOARD_COOKIE, name: SESSION_COOKIE_NAME } as const

/** Whether a cookie holds the session, whole or one part of it. */
export function holdsSession(name: string): boolean {
  return name === SESSION_COOKIE_NAME || name.startsWith(`${SESSION_COOKIE_NAME}.`)
}

/** Whether a cookie is the session's: the session itself, or the verifier of a sign-in under way. */
export function isSessionCookie(name: string): boolean {
  return holdsSession(name) || name.startsWith(`${SESSION_COOKIE_NAME}-`)
}
