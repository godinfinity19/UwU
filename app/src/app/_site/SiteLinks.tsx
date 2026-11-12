'use client';

import { createContext, useContext, type ReactNode } from 'react';

import type { AccountLinks } from '@/lib/urls';

/**
 * Outside a provider the links are the two paths, which every deployment
 * answers itself or forwards to its dashboard (`middleware.ts`).
 */
const SiteLinksCtx = createContext<AccountLinks>({ signup: '/signup', login: '/login' });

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

export function useSiteLinks(): AccountLinks {
  return useContext(SiteLinksCtx);
}
