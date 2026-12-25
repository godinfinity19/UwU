/**
 * Which paths the apex (`uwumat9.com`) answers itself — everything else asked
 * of it is sent to `dashboard.`, and these pages asked of the dashboard are
 * sent back (`middleware.ts`).
 *
 * The public pages are exactly the folders under `app/(site)/`, and
 * `site-paths.test.ts` holds this list to that folder: a page added there and
 * forgotten here would be redirected away from the only host that serves it.
 *
 * Imports nothing: `scripts/ui-check.mjs` loads this file with plain Node,
 * which knows neither the `@/` alias nor an import without its extension
 * (`src/test/script-imports.test.ts`, ISSUES `ME-177`).
 */

/** Where a page posts its error reports (ADR-130): its own host, so the page talks to no other (CSP `connect-src 'self'`). */
export const ERROR_TUNNEL_PATH = '/api/monitoring'

/**
 * Where a platform fetches a clip it was handed the address of, on the dashboard's host (ADR-172): Meta, for a clip no
 * request of ours may carry. The one path a crawler is let reach there (`robotsFor`, `lib/seo/crawlers.ts`).
 */
export const CLIP_FETCH_PATH = '/api/clip-fetch'

/**
 * Where our own server asks the Worker for what only Cloudflare holds: a room, a shared limit, a model that hears. On
 * the apex, which the Worker always answers itself.
 */
export const EDGE_DOOR_PATH = '/api/edge'

/** One folder each under `app/(site)/`; the landing (`/`) is that folder's own page. */
export const SITE_PAGES = [
  '/about',
  '/aup',
  '/careers',
  '/catalogue',
  '/community',
  '/contact',
  '/cookies',
  /* Registered in the Meta app console; its path must not change (OWNER_TASKS د-١٠). */
  '/data-deletion',
  '/faq',
  /* the Product page — the address kept from before the site had separate pages */
  '/features',
  '/how-it-works',
  '/legal',
  '/managed-servers',
  '/partners',
  '/pricing',
  '/privacy',
  '/refunds',
  '/security',
  '/terms',
  '/whitepaper',
] as const

/**
 * Endpoints the apex answers on its own host. `/auth/callback` is where
 * Supabase returns a sign-in started on either host; the cookie it sets is
 * zone-wide, so it does not matter which. The error tunnel takes a page's error
 * reports on the host the page is on (ADR-130): sent to the other host, a
 * report would be a cross-origin request the CSP refuses. The edge door is
 * asked by our own server alone, which follows no redirect.
 */
export const APEX_ENDPOINTS = ['/auth/callback', '/api/auth/signout', '/api/health', ERROR_TUNNEL_PATH, EDGE_DOOR_PATH] as const

/**
 * What a crawler asks a host for before any page — `app/robots.ts`,
 * `app/sitemap.ts` and `app/llms.txt/route.ts`. Each host answers `robots.txt`
 * for itself (the dashboard's says "nothing here"); the other two describe the
 * apex's pages, so the dashboard sends them back.
 */
export const CRAWLER_FILES = ['/robots.txt', '/sitemap.xml', '/llms.txt'] as const

/** Everything the apex serves; any other path is forwarded to `dashboard.`. */
export const APEX_ALLOWED: ReadonlySet<string> = new Set<string>(['/', ...SITE_PAGES, ...APEX_ENDPOINTS, ...CRAWLER_FILES])

/** Paths that belong on the apex only — asked of the dashboard host, they are sent back. */
export const MARKETING_ONLY_PATHS: ReadonlySet<string> = new Set<string>([...SITE_PAGES, '/sitemap.xml', '/llms.txt'])

/**
 * "Is this the dashboard host?" — by the `dashboard.` prefix rather than a
 * configured hostname: `localhost` has to keep serving both halves for local
 * work, and the answer must be the same on every surface (the middleware, the
 * landing's own guard, `robots.txt`).
 */
export function isDashboardHostName(host: string): boolean {
  return host.toLowerCase().startsWith('dashboard.')
}
