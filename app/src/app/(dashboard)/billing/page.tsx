import type { JSX } from 'react';
import type { Metadata } from 'next';

import { getPageOrg } from '@/lib/org/active';
import { createSupabaseServerClient } from '@/lib/supabase/server';

import { BillingView } from './billing-view';
import { rightsShown } from './rights';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Billing — UwUMat9' };

export default async function BillingPage(): Promise<JSX.Element> {
  const { orgId } = await getPageOrg(await createSupabaseServerClient());
  return <BillingView rights={await rightsShown(orgId)} />;
}
