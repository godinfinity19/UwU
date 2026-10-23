import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { readLocale } from '@/lib/locale-server';
import { PrefsProvider } from '@/lib/prefs';

import { SITE_META } from './_site/content';
import { Landing } from './_site/Landing';

export const dynamic = 'force-dynamic';

/**
 * The root domain — uwumat9.com — is the public broker site.
 *
 * `dashboard.uwumat9.com` never renders `<Landing />`: both `middleware.ts` and
 * this server component guard `/` by host, so even a client-side RSC prefetch on
 * the dashboard host redirects straight to `/overview`.
 *
 * The description names engines, so it is composed from the registry in
 * `content.ts` — a search snippet is the page too (ADR-058).
 *
 * The page is rendered per request anyway (the host check), so it reads the
 * visitor's language there too: an Arabic visitor gets Arabic on the first
 * byte instead of English for the second or so until the browser switches it.
 */
export const metadata: Metadata = {
  title: SITE_META.title,
  description: SITE_META.description,
  openGraph: {
    title: SITE_META.title,
    description: SITE_META.ogDescription,
    type: 'website',
  },
};

export default async function RootPage() {
  const host = (await headers()).get('host')?.toLowerCase() ?? '';
  if (host.startsWith('dashboard.')) {
    redirect('/overview');
  }
  return (
    <PrefsProvider initialLocale={await readLocale()}>
      <Landing />
    </PrefsProvider>
  );
}
