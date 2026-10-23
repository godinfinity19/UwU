import type { Metadata } from 'next';

import { OverviewView } from './overview-view';

export const metadata: Metadata = { title: 'Overview — UwUMat9' };

export default function OverviewPage() {
  return <OverviewView />;
}
