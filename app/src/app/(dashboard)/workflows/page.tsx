import type { Metadata } from 'next';

import { WorkflowsView } from './workflows-view';

export const metadata: Metadata = { title: 'Workflows — UwUMat9' };

export default function WorkflowsPage() {
  return <WorkflowsView />;
}
