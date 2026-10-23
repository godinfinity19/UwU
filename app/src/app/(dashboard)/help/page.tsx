import type { Metadata } from 'next';

import { HelpView } from './help-view';

export const metadata: Metadata = { title: 'Help — UwUMat9' };

export default function HelpPage() {
  return <HelpView />;
}
