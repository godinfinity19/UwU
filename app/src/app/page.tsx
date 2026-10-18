import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { Landing } from './_site/Landing';

export const dynamic = 'force-dynamic';

/**
 * The root domain — uwumat9.com — is the public company & broker platform site.
 *
 * `dashboard.uwumat9.com` never renders `<Landing />`: both `middleware.ts` and
 * this server component guard `/` by host so even a client-side RSC prefetch on
 * the dashboard host redirects straight to `/overview`.
 */
export const metadata: Metadata = {
  title: 'UwUMat9 — The Intelligent Automation Broker',
  description:
    'Orchestrate any workflow, AI agent, or media pipeline across n8n, Zapier, Albato, Make, cloud APIs, and global networks from one cognitive command center.',
  openGraph: {
    title: 'UwUMat9 — The Intelligent Automation Broker',
    description:
      'Turn any idea into an autonomous multi-engine workflow with UwUMat9.',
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
