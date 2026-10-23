'use client';

import type { JSX } from 'react';

import { BillingView } from '@/app/(dashboard)/billing/billing-view';
import { EnginesView } from '@/app/(dashboard)/engines/engines-view';
import { HelpView } from '@/app/(dashboard)/help/help-view';
import { OverviewView } from '@/app/(dashboard)/overview/overview-view';
import { RunsView } from '@/app/(dashboard)/runs/runs-view';
import { ServersView } from '@/app/(dashboard)/servers/servers-view';
import { TeamClient } from '@/app/(dashboard)/team/team-client';
import { WorkflowsView } from '@/app/(dashboard)/workflows/workflows-view';
import type { PendingInvite, RosterMember } from '@/lib/org/roster';

import type { PreviewPage } from './pages';

/** A roster as an owner sees it: every member, every pending invitation with its link. */
const MEMBERS: RosterMember[] = [
  { userId: 'u-owner', name: 'Zac', email: 'zac@example.com', handle: 'zac', avatarUrl: null, role: 'owner', joinedAt: '2026-07-09T10:00:00.000Z' },
  { userId: 'u-admin', name: 'Mariam Adel', email: 'mariam@example.com', handle: null, avatarUrl: null, role: 'admin', joinedAt: '2026-09-02T09:30:00.000Z' },
  { userId: 'u-member', name: 'Omar Fathy', email: 'omar@example.com', handle: 'omar', avatarUrl: null, role: 'member', joinedAt: '2026-10-01T12:00:00.000Z' },
  { userId: 'u-viewer', name: null, email: 'accountant@example.com', handle: null, avatarUrl: null, role: 'viewer', joinedAt: '2026-10-20T08:00:00.000Z' },
];
const INVITES: PendingInvite[] = [
  { id: 'i-1', email: 'sara@example.com', role: 'member', token: 'preview-link-for-a-member-invite', expiresAt: '2026-11-04T10:00:00.000Z', createdAt: '2026-10-21T10:00:00.000Z' },
  { id: 'i-2', email: 'partner@example.com', role: 'owner', token: 'preview-link-for-an-owner-invite', expiresAt: '2026-11-05T10:00:00.000Z', createdAt: '2026-10-22T10:00:00.000Z' },
];

function TeamPreview(): JSX.Element {
  const org = { id: '11111111-1111-4111-8111-111111111111', name: 'Acme Trading', slug: 'acme', avatarUrl: null, role: 'owner' as const, memberCount: MEMBERS.length };
  return <TeamClient org={org} myRole="owner" myUserId="u-owner" members={MEMBERS} invites={INVITES} pendingCount={INVITES.length} />;
}

const VIEWS: Record<PreviewPage, () => JSX.Element> = {
  overview: OverviewView,
  engines: EnginesView,
  workflows: WorkflowsView,
  runs: RunsView,
  servers: ServersView,
  billing: BillingView,
  team: TeamPreview,
  help: HelpView,
};

export function PreviewPageBody({ page }: { page: PreviewPage }) {
  const View = VIEWS[page];
  return <View />;
}
