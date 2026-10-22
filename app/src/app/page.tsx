import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { SITE_META } from './_site/content';
import { Landing } from './_site/Landing';

export const dynamic = 'force-dynamic';

/**
 * The root domain — uwumat9.com — is the public company & broker platform site.
 *
 * `dashboard.uwumat9.com` never renders `<Landing />`: both `middleware.ts` and
 * this server component guard `/` by host so even a client-side RSC prefetch on
 * the dashboard host redirects straight to `/overview`.
 *
 * The descriptions name engines, so they are composed from the engine registry
 * in `content.ts` — a search snippet is the page too (ADR-058).
 */
export const metadata: Metadata = {
  title: 'UwUMat9 — The Intelligent Automation Broker',
  description: SITE_META.description,
  openGraph: {
    title: 'UwUMat9 — The Intelligent Automation Broker',
    description: SITE_META.ogDescription,
    type: 'website',
  },
};

export default function RootPage() {
  const host = headers().get('host')?.toLowerCase() ?? '';
  if (host.startsWith('dashboard.')) {
    redirect('/overview');
  }
  return <Landing />;
}
