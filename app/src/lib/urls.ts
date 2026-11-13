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
 * The variables themselves are spelled once, in `lib/env.ts` (`publicOrigins`);
 * this module is the reader every route, action and `getPublicOrigin()` share.
 */

import { publicOrigins } from '@/lib/env';

/** Origin of the apex — the landing page, /login, /signup, /forgot. */
export function appUrl(): string {
  return publicOrigins().app;
}

/** Origin of the dashboard subdomain. Falls back to APP_URL, then to relative. */
export function dashboardUrl(): string {
  return publicOrigins().dashboard || appUrl();
}

/** Where a deployment's sign-up and sign-in pages are. */
export type AccountLinks = { readonly signup: string; readonly login: string };

/**
 * The addresses the public site's buttons use: on the dashboard's host when the
 * deployment has one, paths on the host that was asked when one host serves
 * both halves. Asked of the deployment and never written as a constant, so the
 * development environment does not send its visitor to production (ADR-101).
 */
export function accountLinks(): AccountLinks {
  const origin = dashboardUrl();
  return { signup: `${origin}/signup`, login: `${origin}/login` };
}
