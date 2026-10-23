import type { Metadata } from 'next';

import { BillingView } from './billing-view';

export const metadata: Metadata = { title: 'Billing — UwUMat9' };

export default function BillingPage() {
  return <BillingView />;
}
