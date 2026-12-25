import 'server-only';

import type { VaultShown } from '@/app/(dashboard)/platform/platform-view';
import { standingView, waitingViews } from '@/app/(dashboard)/platform/vault-view';
import { planView, type ErasurePlanView } from '@/app/(dashboard)/platform/erasure-plan';
import { reviewViews, type ReviewView } from '@/app/(dashboard)/platform/review-view';
import { stopViews, type StopView } from '@/app/(dashboard)/platform/stop-view';
import type { Locale } from '@/lib/i18n';
import type { Review } from '@/lib/ops/review';
import type { Stop } from '@/lib/ops/stops';
import type { ErasurePlan } from '@/lib/org/erasure';
import { platformCopy } from '@/lib/platform/copy';

/** A plan the platform page's erasure has read: one organization erased with what goes first, one left. */
const PLAN: ErasurePlan = {
  account: { id: 'a1111111-1111-4111-8111-111111111111', email: 'nora@shop.example.com' },
  organizations: [
    {
      id: '11111111-1111-4111-8111-111111111111',
      name: 'Nora Shop',
      fate: 'erase',
      connected: { exportGrants: 1, publishing: 3, engines: 1, clipFiles: 128, servers: 0 },
    },
    { id: '22222222-2222-4222-8222-222222222222', name: 'Partners', fate: 'leave', connected: null },
  ],
};

/** Two handovers that wait: posts to look for, and an engine that never said it was done. */
const REVIEWS: readonly Review[] = [
  {
    serverId: 'b1111111-1111-4111-8111-111111111111',
    orgId: '11111111-1111-4111-8111-111111111111',
    revision: 3,
    organization: 'Nora Shop',
    since: '2026-10-23T06:40:00.000Z',
    starts: ['c1111111-1111-4111-8111-111111111111', 'c2222222-2222-4222-8222-222222222222'],
    posts: [
      { platform: 'instagram', account: '@nora.shop', clip: 2, at: '2026-10-23T05:05:00.000Z' },
      { platform: 'youtube', account: 'Nora Shop', clip: 5, at: '2026-10-23T05:20:00.000Z' },
    ],
    silent: false,
  },
  {
    serverId: 'b2222222-2222-4222-8222-222222222222',
    orgId: '22222222-2222-4222-8222-222222222222',
    revision: 5,
    organization: 'Partners',
    since: '2026-10-23T07:10:00.000Z',
    starts: ['c3333333-3333-4333-8333-333333333333'],
    posts: [],
    silent: true,
  },
];

/** Two servers whose return stopped: a rebuild that did not come up, and a reinstall nobody answered for. */
const STOPS: readonly Stop[] = [
  {
    serverId: 'b3333333-3333-4333-8333-333333333333',
    orgId: '11111111-1111-4111-8111-111111111111',
    revision: 9,
    organization: 'Nora Shop',
    step: 'rebuilding',
    since: '2026-10-23T05:30:00.000Z',
  },
  {
    serverId: 'b4444444-4444-4444-8444-444444444444',
    orgId: '22222222-2222-4222-8222-222222222222',
    revision: 7,
    organization: 'Partners',
    step: 'reinstall',
    since: '2026-10-23T06:15:00.000Z',
  },
];

/** The administrator the preview stands for, who is not the account above. */
const ADMIN = 'f0000000-0000-4000-8000-000000000001';

/** The erasure card's plan, in the preview's language, through the words the action itself uses. */
export function previewErasure(locale: Locale): ErasurePlanView {
  return planView(platformCopy(locale).erasure, PLAN, ADMIN, 'preview-reading');
}

/** The review card's handovers, in the preview's language, through the words the page itself uses. */
export function previewReviews(locale: Locale): readonly ReviewView[] {
  return reviewViews(platformCopy(locale), locale, REVIEWS);
}

/** The stopped servers' card, the same way. */
export function previewStops(locale: Locale): readonly StopView[] {
  return stopViews(platformCopy(locale), locale, STOPS);
}

/** Vault with one organization looked up, a new consumer's secret on the screen, and one call that waits. */
export function previewVault(locale: Locale, empty: boolean): VaultShown {
  const words = platformCopy(locale).vault;
  const functions = ['vault://media/analyze'];
  if (empty) return { waiting: [], functions };
  const org = '11111111-1111-4111-8111-111111111111';
  const consumer = 'd1111111-1111-4111-8111-111111111111';
  const grants = [
    { id: 'e1111111-1111-4111-8111-111111111111', fn: functions[0]!, budgetUnits: 100, used: 12, expiresAt: Date.parse('2099-10-01'), revoked: false },
    { id: 'e2222222-2222-4222-8222-222222222222', fn: functions[0]!, budgetUnits: 10, used: 10, expiresAt: Date.parse('2026-01-01'), revoked: false },
  ];
  return {
    functions,
    waiting: waitingViews(words, locale, [{ org, consumer, requestId: 'request-7f3a', fn: functions[0]!, organization: 'Nora Shop', since: '2026-10-23T06:40:00.000Z' }]),
    start: {
      credential: `${consumer}.not-a-real-secret`,
      standing: standingView(words, locale, {
        id: org,
        name: 'Nora Shop',
        consumers: [
          { id: consumer, name: 'clip runtime', kind: 'server', revoked: false, grants },
          { id: 'd2222222-2222-4222-8222-222222222222', name: 'old test', kind: 'standalone', revoked: true, grants: [] },
        ],
      }),
    },
  };
}
