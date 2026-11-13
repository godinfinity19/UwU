'use client';

import { createContext, useContext, type ReactNode } from 'react';

import type { AccountLinks } from '@/lib/urls';

const SiteLinksCtx = createContext<AccountLinks | null>(null);

/**
 * Where this deployment's sign-up and sign-in pages are, for the site's
 * buttons. The site's layout asks the server (`accountLinks()`, `lib/urls.ts`)
 * and hands the answer down: production names the dashboard's host, a
 * deployment on one host (the development environment, a local run) stays on
 * the host that was asked.
 *
 * Never a constant. A button with production's address written into it sends a
 * visitor of the development site to production, and the two look the same
 * (ADR-101, `src/test/production-addresses.test.ts`).
 */
export function SiteLinksProvider({ links, children }: { links: AccountLinks; children: ReactNode }) {
  return <SiteLinksCtx.Provider value={links}>{children}</SiteLinksCtx.Provider>;
}

/**
 * Fails loudly outside the site's layout: a guess there (a path) would be
 * redirected across hosts on the apex and break the link's prefetch, and no
 * guess is right on every deployment.
 */
export function useSiteLinks(): AccountLinks {
  const links = useContext(SiteLinksCtx);
  if (!links) {
    throw new Error('useSiteLinks: a site button was rendered outside the site layout, which says where this deployment signs people up');
  }
  return links;
}
