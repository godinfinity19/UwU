import { zoneCookieOptions } from '@/lib/env'

/**
 * The session cookie's name in both databases. `@supabase/ssr` would name it from the first label of the address's host
 * (`sb-<label>-auth-token`), so our own database's address would sign everyone out. This is the name production's cookie
 * already has, from its Supabase project's address, so no deploy and no move changes it. The chunks (`.0`, `.1`) and
 * the PKCE verifier follow it, since it is the client's storage key.
 */
export const SESSION_COOKIE_NAME = 'sb-tzdrfyzlnicpwawgdtxv-auth-token'

/** The session cookie's attributes: the zone's own, and its name. Not for the organisation's cookie. */
export const sessionCookieOptions = () => ({ ...zoneCookieOptions(), name: SESSION_COOKIE_NAME })
