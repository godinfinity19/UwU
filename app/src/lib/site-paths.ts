/**
 * Which paths the apex (`uwumat9.com`) answers itself — everything else asked
 * of it is sent to `dashboard.`, and these pages asked of the dashboard are
 * sent back (`middleware.ts`).
 *
 * The public pages are exactly the folders under `app/(site)/`, and
 * `site-paths.test.ts` holds this list to that folder: a page added there and
 * forgotten here would be redirected away from the only host that serves it.
 */

/** One folder each under `app/(site)/`; the landing (`/`) is that folder's own page. */
export const SITE_PAGES = [
  '/about',
  '/aup',
  '/careers',
  '/contact',
  /* Registered in the Meta app console; its path must not change (OWNER_TASKS د-١٠). */
  '/data-deletion',
  '/faq',
  '/features',
  '/partners',
  '/pricing',
  '/privacy',
  '/terms',
] as const

/**
 * Endpoints the apex answers on its own host. `/auth/callback` is where
 * Supabase returns a sign-in started on either host; the cookie it sets is
 * zone-wide, so it does not matter which.
 */
export const APEX_ENDPOINTS = ['/auth/callback', '/api/auth/signout', '/api/health'] as const

/** Everything the apex serves; any other path is forwarded to `dashboard.`. */
export const APEX_ALLOWED: ReadonlySet<string> = new Set<string>(['/', ...SITE_PAGES, ...APEX_ENDPOINTS])

/** Pages that belong on the apex only — asked of the dashboard host, they are sent back. */
export const MARKETING_ONLY_PATHS: ReadonlySet<string> = new Set<string>(SITE_PAGES)
