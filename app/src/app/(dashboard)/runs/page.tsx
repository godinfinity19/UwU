import type { Metadata } from 'next';

import { RunsView } from './runs-view';

export const metadata: Metadata = { title: 'Processing — UwUMat9' };

export default function RunsPage() {
  return <RunsView />;
}
