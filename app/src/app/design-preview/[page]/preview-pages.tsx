'use client';

import type { JSX } from 'react';

import { BillingView } from '@/app/(dashboard)/billing/billing-view';
import { EnginesView } from '@/app/(dashboard)/engines/engines-view';
import { HelpView } from '@/app/(dashboard)/help/help-view';
import { OverviewView } from '@/app/(dashboard)/overview/overview-view';
import { RunsView } from '@/app/(dashboard)/runs/runs-view';
import { ServersView } from '@/app/(dashboard)/servers/servers-view';
import { WorkflowsView } from '@/app/(dashboard)/workflows/workflows-view';

import type { PreviewPage } from './pages';

const VIEWS: Record<PreviewPage, () => JSX.Element> = {
  overview: OverviewView,
  engines: EnginesView,
  workflows: WorkflowsView,
  runs: RunsView,
  servers: ServersView,
  billing: BillingView,
  help: HelpView,
};

export function PreviewPageBody({ page }: { page: PreviewPage }) {
  const View = VIEWS[page];
  return <View />;
}
