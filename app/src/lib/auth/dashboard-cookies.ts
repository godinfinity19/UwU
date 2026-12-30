/**
 * What a cookie of the dashboard is set with, and cleared with: the session (`lib/supabase/session-cookie.ts`) and the
 * open organisation (`lib/org/active.ts`). It belongs to the one host that set it, and no script on a page reads it.
 *
 * Their names begin `__Host-`, so the browser holds us to it: it keeps such a cookie only when it is Secure, for the
 * whole path and without a Domain, and no other host of the zone can set one. A clear needs the same attributes, or the
 * browser leaves the cookie where it is. Chromium takes them on `http://localhost` too; a local run opened by the
 * machine's address in place of `localhost` cannot sign in.
 */
export const DASHBOARD_COOKIE = { path: '/', secure: true, httpOnly: true, sameSite: 'lax' } as const

/**
 * How a cookie is taken back, beside the attributes it was set with. The date does it: Next writes a route's cookies out
 * a second time once the route has touched the request's own, and a `Max-Age` of zero is lost on that way.
 */
export const TAKEN_BACK = { maxAge: 0, expires: new Date(0) } as const
