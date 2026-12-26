'use client';

import type { JSX } from 'react';

import { AccountForm } from '@/app/(dashboard)/account/account-form';
import { PasswordForm } from '@/app/(dashboard)/account/password/password-form';
import { BillingView } from '@/app/(dashboard)/billing/billing-view';
import { EnginesView } from '@/app/(dashboard)/engines/engines-view';
import { HelpView } from '@/app/(dashboard)/help/help-view';
import { PublishingView } from '@/app/(dashboard)/publishing/publishing-view';
import { OverviewView } from '@/app/(dashboard)/overview/overview-view';
import type { PublishingFeed } from '@/app/(dashboard)/runs/publishing-feed';
import { RunsView } from '@/app/(dashboard)/runs/runs-view';
import { ServersView } from '@/app/(dashboard)/servers/servers-view';
import { OrgForm } from '@/app/(dashboard)/settings/org-form';
import { TeamClient } from '@/app/(dashboard)/team/team-client';
import { WorkflowsView } from '@/app/(dashboard)/workflows/workflows-view';
import type { Holding } from '@/lib/entitlements/holdings';
import type { PendingInvite, RosterMember } from '@/lib/org/roster';
import { useT } from '@/lib/prefs';
import { FIXTURE_INSTAGRAM_ACCOUNT, FIXTURE_PAGE_ACCOUNT, FIXTURE_X_ACCOUNT, FIXTURE_YOUTUBE_ACCOUNT, fixtureRunId } from '@/lib/workspace/fixtures';
import type { DoorId } from '@/lib/templates/content-repost/doors';
import { PageHeader } from '@/components/shell/PageHeader';

import { ClipsSourceProvider } from '@/app/(dashboard)/workflows/clips-source';

import { AutomationPreview, ChannelVideosPreview, ClipsPreview, HistoryPreview, InsightsPreview, PREVIEW_CLIPS_SOURCE, WriterPreview, type PreviewField } from './clips-preview';
import type { ClientPreviewPage } from './pages';
import { ProgressPreview } from './progress-preview';
import type { PreviewPull } from './takeout-preview';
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

/** Settings: the organization's own name, slug and picture — nothing of the installation's (ADR-087). */
function SettingsPreview(): JSX.Element {
  const t = useT();
  return (
    <>
      <PageHeader title={t('set.title')} lede={t('set.lede')} />
      <OrgForm org={ORG} role="owner" />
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

const PUB_PAGE = 'a0000000-0000-4000-8000-000000000001';

/**
 * Publishing (ADR-108, ADR-118): a Page and its Instagram account connected, a second Page whose sign-in Meta no
 * longer accepts, a YouTube channel just connected, TikTok not connected yet, and a Meta sign-in that left three
 * Pages to choose from, one the person cannot publish on, a Snapchat public profile, and X, Pinterest and Vimeo
 * accounts. Empty: nothing connected and nothing waiting, and the apps of every platform but Meta and Google not set up
 * on this installation.
 */
/** An account with no picture and no page of its own on its platform, connected before the preview's instant. */
const NO_FACE = { connectedAt: '2026-10-20T09:00:00.000Z', picture: null, link: null, unlinked: false } as const;

function PublishingPreview({ empty }: { empty: boolean }): JSX.Element {
  if (empty) {
    return (
      <PublishingView
        accounts={[]}
        choice={null}
        outcome={null}
        signIn={null}
        availability={{ meta: true, youtube: true, tiktok: false, snapchat: false, x: false, pinterest: false, vimeo: false }}
        problem={null}
      />
    );
  }
  return (
    <PublishingView
      accounts={[
        { ...NO_FACE, id: PUB_PAGE, platform: 'facebook', name: 'Corner Shop', handle: null, parentId: null, status: 'connected' },
        { ...NO_FACE, id: 'a0000000-0000-4000-8000-000000000002', platform: 'instagram', name: 'cornershop', handle: 'cornershop', parentId: PUB_PAGE, status: 'connected' },
        { ...NO_FACE, id: 'a0000000-0000-4000-8000-000000000003', platform: 'facebook', name: 'Corner Shop Alexandria', handle: null, parentId: null, status: 'error' },
        {
          id: 'a0000000-0000-4000-8000-000000000004',
          platform: 'youtube',
          name: 'Corner Shop TV',
          handle: '@cornershoptv',
          parentId: null,
          status: 'connected',
          unlinked: false,
          // the channel just connected: written last, with a picture (the hero's, since a channel's own comes through its route)
          connectedAt: '2026-10-23T08:14:00.000Z',
          picture: '/brand/eco-hero-640.webp',
          link: 'https://www.youtube.com/channel/UCa1b2c3d4e5f6g7h8i9j0kL',
        },
        { ...NO_FACE, id: 'a0000000-0000-4000-8000-000000000005', platform: 'snapchat', name: 'Corner Shop', handle: 'cornershop', parentId: null, status: 'connected' },
        { ...NO_FACE, id: 'a0000000-0000-4000-8000-000000000006', platform: 'x', name: 'Corner Shop', handle: 'cornershop', parentId: null, status: 'connected' },
        { ...NO_FACE, id: 'a0000000-0000-4000-8000-000000000007', platform: 'pinterest', name: 'Corner Shop', handle: 'cornershop', parentId: null, status: 'connected' },
        { ...NO_FACE, id: 'a0000000-0000-4000-8000-000000000008', platform: 'vimeo', name: 'Corner Shop', handle: null, parentId: null, status: 'connected' },
      ]}
      choice={[
        { id: '1111', name: 'Corner Shop', instagram: 'cornershop', canPublish: true },
        { id: '2222', name: 'Corner Shop Alexandria', instagram: null, canPublish: true },
        { id: '3333', name: 'An old fan page', instagram: null, canPublish: false },
      ]}
      outcome="choose"
      signIn={{ platform: 'youtube', outcome: 'connected' }}
      availability={{ meta: true, youtube: true, tiktok: true, snapchat: true, x: true, pinterest: true, vimeo: true }}
      problem={null}
    />
  );
}

/**
 * The fixture organisation's publishing as Processing lists it (ADR-122), every way a clip can stand, timed around
 * the preview's own instant (08:15 on 23 October 2026): one being sent, one with its platform, one waiting for its
 * time, one up with its link, and one refused.
 */
const FEED: PublishingFeed = {
  accounts: [
    { id: FIXTURE_PAGE_ACCOUNT, platform: 'facebook', name: 'Corner Shop' },
    { id: FIXTURE_INSTAGRAM_ACCOUNT, platform: 'instagram', name: '@cornershop' },
    { id: FIXTURE_YOUTUBE_ACCOUNT, platform: 'youtube', name: 'Corner Shop' },
    { id: FIXTURE_X_ACCOUNT, platform: 'x', name: '@cornershop' },
  ],
  publications: [
    { id: 'b1000000-0000-4000-8000-000000000001', accountId: FIXTURE_YOUTUBE_ACCOUNT, runId: fixtureRunId(13), clipNumber: 3, status: 'uploading', permalink: null, error: null, scheduledFor: null, updatedAt: '2026-10-23T08:14:10.000Z' },
    { id: 'b1000000-0000-4000-8000-000000000002', accountId: FIXTURE_INSTAGRAM_ACCOUNT, runId: fixtureRunId(13), clipNumber: 1, status: 'processing', permalink: null, error: null, scheduledFor: null, updatedAt: '2026-10-23T08:11:00.000Z' },
    { id: 'b1000000-0000-4000-8000-000000000003', accountId: FIXTURE_INSTAGRAM_ACCOUNT, runId: fixtureRunId(13), clipNumber: 3, status: 'scheduled', permalink: null, error: null, scheduledFor: '2026-10-23T18:30:00.000Z', updatedAt: '2026-10-23T08:02:00.000Z' },
    { id: 'b1000000-0000-4000-8000-000000000004', accountId: FIXTURE_PAGE_ACCOUNT, runId: fixtureRunId(13), clipNumber: 1, status: 'published', permalink: 'https://www.facebook.com/reel/1', error: null, scheduledFor: null, updatedAt: '2026-10-23T07:35:00.000Z' },
    { id: 'b1000000-0000-4000-8000-000000000005', accountId: FIXTURE_X_ACCOUNT, runId: fixtureRunId(13), clipNumber: 1, status: 'failed', permalink: null, error: 'pub.err.limit', scheduledFor: null, updatedAt: '2026-10-23T06:10:00.000Z' },
  ],
};
const NO_FEED: PublishingFeed = { accounts: [], publications: [] };

/** Processing follows the fixture's clips runs that wait or work: here they answer as they do on the clips preview. */
function RunsPreview({ empty }: { empty: boolean }): JSX.Element {
  return (
    <ClipsSourceProvider source={PREVIEW_CLIPS_SOURCE}>
      <RunsView publishing={empty ? NO_FEED : FEED} />
    </ClipsSourceProvider>
  );
}

/** Workflows asks each engine whether it holds the clips workflow: here they answer as they do on the clips preview. */
function WorkflowsPreview(): JSX.Element {
  return (
    <ClipsSourceProvider source={PREVIEW_CLIPS_SOURCE}>
      <WorkflowsView />
    </ClipsSourceProvider>
  );
}

/**
 * What the billing page adds for an organization that was granted something (W-222 (h)): a package about to shrink, with
 * one workflow that stays, one that pauses then and one paused already, beside a product given by name; `?state=empty`
 * is the part that could not be read.
 */
const HOLDINGS: readonly Holding[] = [
  {
    grant: 'grant-preview-1',
    allowance: { ceiling: 'medium', units: 6 },
    products: [],
    endsAt: Date.parse('2026-12-31T00:00:00Z'),
    used: 15,
    installs: [
      { id: 'd1000000-0000-4000-8000-000000000001', product: 'content-repost', units: 3, runs: true, pauses: false },
      { id: 'd1000000-0000-4000-8000-000000000002', product: 'support-triage', units: 9, runs: false, pauses: false },
      { id: 'd1000000-0000-4000-8000-000000000003', product: 'daily-report', units: 3, runs: true, pauses: true },
    ],
    coming: { at: Date.parse('2026-11-01T00:00:00Z'), allowance: { ceiling: 'medium', units: 3 }, products: [] },
  },
  { grant: 'grant-preview-2', allowance: null, products: ['lead-capture', 'order-confirmation'], endsAt: null, used: 0, installs: [], coming: null },
];

function BillingRightsPreview({ empty }: { empty: boolean }): JSX.Element {
  return <BillingView rights={empty ? 'unread' : HOLDINGS} />;
}

/**
 * `empty` is the preview's `?state=empty` — the views that read the workspace get it from the fixture instead.
 * `inside` says `?country=` names one of the automatic way's countries (ADR-173), and `field` the state `?field=`
 * opens the clips page's one field in; `pull` how a pull from a Takeout archive goes there. `firstVisit` lets that
 * page's tour open by itself (`?tour=first`).
 */
type ViewProps = { empty: boolean; inside: boolean; field: PreviewField | null; trial: readonly DoorId[]; pull: PreviewPull | null; firstVisit: boolean };

const VIEWS: Record<ClientPreviewPage, (props: ViewProps) => JSX.Element> = {
  overview: OverviewView,
  engines: EnginesView,
  workflows: WorkflowsPreview,
  publishing: PublishingPreview,
  runs: RunsPreview,
  servers: ServersView,
  billing: () => <BillingView rights={null} />,
  'billing-rights': BillingRightsPreview,
  team: TeamPreview,
  settings: SettingsPreview,
  account: AccountPreview,
  password: PasswordPreview,
  help: HelpView,
  workflow: WorkflowPreview,
  progress: ProgressPreview,
  clips: ClipsPreview,
  writer: WriterPreview,
  'channel-videos': ChannelVideosPreview,
  automation: AutomationPreview,
  history: HistoryPreview,
  insights: InsightsPreview,
};

export function PreviewPageBody({ page, ...props }: ViewProps & { page: ClientPreviewPage }) {
  const View = VIEWS[page];
  return <View {...props} />;
}
