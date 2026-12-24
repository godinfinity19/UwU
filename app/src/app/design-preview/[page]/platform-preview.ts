import 'server-only';

import { planView, type ErasurePlanView } from '@/app/(dashboard)/platform/erasure-plan';
import { reviewViews, type ReviewView } from '@/app/(dashboard)/platform/review-view';
import type { Locale } from '@/lib/i18n';
import type { Review } from '@/lib/ops/review';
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

/** The administrator the preview stands for, who is not the account above. */
const ADMIN = 'f0000000-0000-4000-8000-000000000001';

/** The erasure card's plan, in the preview's language, through the words the action itself uses. */
export function previewErasure(locale: Locale): ErasurePlanView {
  return planView(platformCopy(locale).erasure, PLAN, ADMIN, 'preview-reading');
}

/** The review card's handovers, in the preview's language, through the words the page itself uses. */
export function previewReviews(locale: Locale): readonly ReviewView[] {
  return reviewViews(platformCopy(locale).review, locale, REVIEWS);
}
