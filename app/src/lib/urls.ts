/**
 * Absolute origins for the two hosts this app answers on.
 *
 * The apex serves the landing page and auth; `dashboard.` serves the dashboard.
 * Every post-auth redirect used to be a bare relative path, which is correct only
 * while both live on one host — after the split, `redirect('/overview')` issued
 * from the apex resolves to `uwumat9.com/overview`, which is not the dashboard.
 *
 * Both helpers return `''` when their variable is unset, so the caller's
 * `${dashboardUrl()}/overview` collapses back to the relative `/overview`. That
 * is what keeps `localhost:3000` working: one origin, no env, no absolute URLs.
 * Never make these throw — a missing variable must degrade to today's behaviour,
 * not break the login.
 *
 * `APP_URL` already existed and is already read by `lib/oauth/index.ts`'s
 * `getPublicOrigin()`; it is reused here rather than duplicated.
 */

const trim = (v: string | undefined): string => v?.trim().replace(/\/+$/, '') ?? '';

/** Origin of the apex — the landing page, /login, /signup, /forgot. */
export function appUrl(): string {
  return trim(process.env.APP_URL);
}

/** Origin of the dashboard subdomain. Falls back to APP_URL, then to relative. */
export function dashboardUrl(): string {
  return trim(process.env.DASHBOARD_URL) || appUrl();
}
