import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { JsonLd } from '@/app/_site/JsonLd';
import { landingJsonLd } from '@/app/_site/jsonld';
import { Landing } from '@/app/_site/Landing';
import { sitePageMetadata } from '@/app/_site/metadata';
import { readLocale } from '@/lib/locale-server';
import { isDashboardHostName } from '@/lib/site-paths';

export const dynamic = 'force-dynamic';

/**
 * The root domain — uwumat9.com — is the public broker site.
 *
 * `dashboard.uwumat9.com` never renders `<Landing />`: both `middleware.ts` and
 * this server component guard `/` by host, so even a client-side RSC prefetch on
 * the dashboard host redirects straight to `/overview`.
 *
 * The description names engines, so it is composed from the registry in
 * `content.ts` — a search snippet is the page too (ADR-058). The share card
 * keeps the hero's three short sentences.
 *
 * The visitor's language comes from `(site)/layout.tsx`, read on the server
 * like every other public page; the structured data is written in it too.
 */
export const metadata: Metadata = sitePageMetadata('/');

export default async function RootPage() {
  if (isDashboardHostName((await headers()).get('host') ?? '')) {
    redirect('/overview');
  }
  return (
    <>
      <JsonLd data={landingJsonLd(await readLocale())} />
      <Landing />
    </>
  );
}
