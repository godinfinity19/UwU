import type { Metadata } from 'next'

import { sitePageMetadata } from '@/app/_site/metadata'

import { CookiesView } from './cookies-view'

/**
 * The cookie policy (ADR-084): every cookie the site and the product set,
 * read from the code on 2026-10-24 — `rf_locale_v2` (`lib/i18n.ts`), the
 * session (`lib/supabase/session-cookie.ts`, kept 400 days by `@supabase/ssr`),
 * the open organisation (`lib/org/active.ts`) — and the ones the delivery
 * network may set. Pending
 * the owner's review with the other legal pages (OWNER_TASKS د-١٠).
 */
export const metadata: Metadata = sitePageMetadata('/cookies')

export default function CookiesPage() {
  return <CookiesView />
}
