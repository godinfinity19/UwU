'use client';

import type { JSX } from 'react';

import { AccountForm } from '@/app/(dashboard)/account/account-form';
import { PasswordForm } from '@/app/(dashboard)/account/password/password-form';
import { BillingView } from '@/app/(dashboard)/billing/billing-view';
import { EnginesView } from '@/app/(dashboard)/engines/engines-view';
import { HelpView } from '@/app/(dashboard)/help/help-view';
import { OverviewView } from '@/app/(dashboard)/overview/overview-view';
import { RunsView } from '@/app/(dashboard)/runs/runs-view';
import { ServersView } from '@/app/(dashboard)/servers/servers-view';
import { HostingProviderCard } from '@/app/(dashboard)/settings/hosting-provider';
import { KeyRotationCard } from '@/app/(dashboard)/settings/key-rotation';
import { OrgForm } from '@/app/(dashboard)/settings/org-form';
import { TeamClient } from '@/app/(dashboard)/team/team-client';
import { WorkflowsView } from '@/app/(dashboard)/workflows/workflows-view';
import type { PendingInvite, RosterMember } from '@/lib/org/roster';
import { useT } from '@/lib/prefs';
import { PageHeader } from '@/components/shell/PageHeader';

import type { PreviewPage } from './pages';
import { WorkflowPreview } from './workflow-preview';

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

const ORG = { id: '11111111-1111-4111-8111-111111111111', name: 'Acme Trading', slug: 'acme', avatarUrl: null, role: 'owner' as const, memberCount: MEMBERS.length };

function TeamPreview(): JSX.Element {
  return <TeamClient org={ORG} myRole="owner" myUserId="u-owner" members={MEMBERS} invites={INVITES} pendingCount={INVITES.length} />;
}

/** Settings as a platform administrator sees it — the only person the rotation and hosting cards are rendered for. */
function SettingsPreview(): JSX.Element {
  const t = useT();
  return (
    <>
      <PageHeader title={t('set.title')} lede={t('set.lede')} />
      <OrgForm org={ORG} role="owner" />
      <KeyRotationCard />
      <HostingProviderCard />
    </>
  );
}

/** The person's own page: a profile with a handle and no picture, and the id support asks for. */
function AccountPreview(): JSX.Element {
  const t = useT();
  return (
    <>
      <PageHeader title={t('acct.title')} lede={t('acct.lede')} />
      <AccountForm fullName="Zac" handle="zac" avatarUrl="" email="zac@example.com" userId="2b6f0cfa-6a3e-4a8e-9a57-3f1b2c4d5e6f" />
    </>
  );
}

/** Where a reset e-mail lands, and where "Change password" goes. */
function PasswordPreview(): JSX.Element {
  const t = useT();
  return (
    <>
      <PageHeader title={t('pw.title')} lede={t('pw.lede')} />
      <PasswordForm email="zac@example.com" />
    </>
  );
}

/** `empty` is the preview's `?state=empty` — the views that read the workspace get it from the fixture instead. */
const VIEWS: Record<PreviewPage, (props: { empty: boolean }) => JSX.Element> = {
  overview: OverviewView,
  engines: EnginesView,
  workflows: WorkflowsView,
  runs: RunsView,
  servers: ServersView,
  billing: BillingView,
  team: TeamPreview,
  settings: SettingsPreview,
  account: AccountPreview,
  password: PasswordPreview,
  help: HelpView,
  workflow: WorkflowPreview,
};

export function PreviewPageBody({ page, empty }: { page: PreviewPage; empty: boolean }) {
  const View = VIEWS[page];
  return <View empty={empty} />;
}
