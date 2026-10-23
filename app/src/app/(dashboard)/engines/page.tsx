import type { Metadata } from 'next';

import { EnginesView } from './engines-view';

export const metadata: Metadata = { title: 'Engines — UwUMat9' };

export default function EnginesPage() {
  return <EnginesView />;
}
