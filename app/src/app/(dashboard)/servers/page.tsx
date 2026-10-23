import type { Metadata } from 'next';

import { ServersView } from './servers-view';

export const metadata: Metadata = { title: 'Managed servers — UwUMat9' };

export default function ServersPage() {
  return <ServersView />;
}
