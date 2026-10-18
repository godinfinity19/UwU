/**
 * ════════════════════════════════════════════════════════════════════════════
 *  The plan catalogue — what each subscription tier actually buys.
 * ════════════════════════════════════════════════════════════════════════════
 *
 * Pure data and pure functions. No I/O, no Supabase, no React: the numbers a
 * customer is shown on the subscription page and the number the server admits a
 * job against have to be the *same literal*, so they live here once and are read
 * from both sides.
 *
 * ## What the product sells
 *
 * A ready-made n8n workflow plus this dashboard. The dashboard connects the
 * customer's OWN n8n server, installs the workflow, produces their first video,
 * then automates it. So the unit that costs us anything is a **source video** —
 * one long upload that the workflow downloads, transcribes, and cuts.
 *
 * ## ⚠️ Exactly ONE number in this file is machine-enforced
 *
 * `monthlySourceVideos`, at the moment a job is admitted — see
 * `lib/plans/quota.ts`. Everything else is a commercial description:
 *
 *  · `reelsPerSourceVideo` is `moments.slice(0, 3)` inside the workflow JSON,
 *    and that JSON runs on the CUSTOMER'S OWN n8n server where they can open it
 *    and change the number. It is stated here because it is what the plan
 *    promises, never because we can hold them to it.
 *  · `seats` has no gate — invitations are not built (`capability('team.invite')`
 *    is `planned`).
 *  · `priceNoteAr` is deliberately not a price. There is no payment integration
 *    in this codebase — no checkout, no webhook, no provider — so printing a
 *    figure would be inventing a commercial fact.
 *
 * ## Why the shared capabilities are repeated on every plan
 *
 * A capability listed under `creator` but not under `free` is a claim that the
 * code refuses free workspaces something. It does not. Every capability below
 * that corresponds to a *code path* therefore appears on all three plans, and
 * the only entries that vary are the ones fulfilled by a human off-platform.
 * A comparison table that gates a feature the software does not gate is a lie
 * with a checkmark next to it.
 */

import type { Tier } from '@/lib/types';

/* ── capabilities ────────────────────────────────────────────────────────── */

export type PlanCapability =
  | 'workflowInstall'
  | 'manualUrl'
  | 'autoLatest'
  | 'scheduling'
  | 'multiPlatform'
  | 'analytics'
  | 'prioritySupport'
  | 'onboardingSession';

export const CAPABILITY_LABEL_AR: Readonly<Record<PlanCapability, string>> = {
  workflowInstall: 'Install workflow on your own n8n server',
  manualUrl: 'Paste a video URL and trigger production manually',
  autoLatest: 'Auto-capture latest video from connected channel',
  scheduling: 'Schedule publishing on the calendar',
  multiPlatform: 'Publish to all connected social platforms',
  analytics: 'Post-publish performance analytics',
  prioritySupport: 'Priority email support',
  onboardingSession: 'Live 1-on-1 onboarding & setup session',
};

export const CAPABILITY_LABEL_EN: Readonly<Record<PlanCapability, string>> = {
  workflowInstall: 'Install workflow on your own n8n server',
  manualUrl: 'Paste a video URL and trigger production manually',
  autoLatest: 'Auto-capture latest video from connected channel',
  scheduling: 'Schedule publishing on the calendar',
  multiPlatform: 'Publish to all connected social platforms',
  analytics: 'Post-publish performance analytics',
  prioritySupport: 'Priority email support',
  onboardingSession: 'Live 1-on-1 onboarding & setup session',
};

/**
 * The capabilities that exist as code paths in this product. They are identical
 * on every plan for the reason stated in the file header, and they are exported
 * so the comparison table cannot drift from the per-plan lists below.
 */
const SOFTWARE_CAPABILITIES = [
  'workflowInstall',
  'manualUrl',
  'autoLatest',
  'scheduling',
  'multiPlatform',
  'analytics',
] as const satisfies readonly PlanCapability[];

/** every capability, in the order a comparison table should list them */
export const ALL_CAPABILITIES = [
  ...SOFTWARE_CAPABILITIES,
  'prioritySupport',
  'onboardingSession',
] as const satisfies readonly PlanCapability[];

/* ── the plans ───────────────────────────────────────────────────────────── */

export type Plan = {
  readonly id: Tier;
  readonly nameAr: string;
  readonly nameEn: string;
  /** one sentence on who the plan is for */
  readonly taglineAr: string;
  readonly taglineEn: string;
  /** ⚠️ THE enforced number — source videos admitted per calendar month */
  readonly monthlySourceVideos: number;
  /** what the workflow cuts from each source video; promised, not enforced */
  readonly reelsPerSourceVideo: number;
  readonly seats: number;
  /** never a figure — there is no payment integration to charge one */
  readonly priceNoteAr: string;
  readonly priceNoteEn: string;
  readonly capabilities: readonly PlanCapability[];
};

/**
 * Three reels per source video is the workflow's own shape — the Gemini step
 * returns moments and the pipeline keeps the first three. Raising it per plan
 * would mean shipping a different workflow JSON per tier, which nothing does,
 * so the figure is a constant rather than a per-plan field pretending to vary.
 */
const REELS_PER_SOURCE_VIDEO = 3;

export const PLANS: Readonly<Record<Tier, Plan>> = {
  free: {
    id: 'free',
    nameAr: 'Free Plan',
    nameEn: 'Free Plan',
    taglineAr: '1 source video per month — enough to experience the full pipeline through your first 3 reels.',
    taglineEn: '1 source video per month — enough to experience the full pipeline through your first 3 reels.',
    monthlySourceVideos: 1,
    reelsPerSourceVideo: REELS_PER_SOURCE_VIDEO,
    seats: 1,
    priceNoteAr: 'Free',
    priceNoteEn: 'Free',
    capabilities: SOFTWARE_CAPABILITIES,
  },
  creator: {
    id: 'creator',
    nameAr: 'Creator Plan',
    nameEn: 'Creator Plan',
    taglineAr: 'Steady weekly production cadence for solo creators managing their own channels.',
    taglineEn: 'Steady weekly production cadence for solo creators managing their own channels.',
    monthlySourceVideos: 12,
    reelsPerSourceVideo: REELS_PER_SOURCE_VIDEO,
    seats: 3,
    priceNoteAr: 'Quoted on contact',
    priceNoteEn: 'Quoted on contact',
    capabilities: [...SOFTWARE_CAPABILITIES, 'prioritySupport'],
  },
  business: {
    id: 'business',
    nameAr: 'Business Plan',
    nameEn: 'Business Plan',
    taglineAr: 'Full production team inside one workspace with near-daily output volume.',
    taglineEn: 'Full production team inside one workspace with near-daily output volume.',
    monthlySourceVideos: 40,
    reelsPerSourceVideo: REELS_PER_SOURCE_VIDEO,
    seats: 10,
    priceNoteAr: 'Quoted on contact',
    priceNoteEn: 'Quoted on contact',
    capabilities: [...SOFTWARE_CAPABILITIES, 'prioritySupport', 'onboardingSession'],
  },
};

/** ascending by allowance — the order a comparison table reads in */
export const PLAN_ORDER = ['free', 'creator', 'business'] as const satisfies readonly Tier[];

/* ── pure lookups ────────────────────────────────────────────────────────── */

/** The plan a tier names. Total over `Tier`, so there is no missing-plan case. */
export function planFor(tier: Tier): Plan {
  return PLANS[tier];
}

/** what a full month of the allowance yields in finished reels */
export function monthlyReelAllowance(plan: Plan): number {
  return plan.monthlySourceVideos * plan.reelsPerSourceVideo;
}

/** The next plan up, or null at the top. Drives the upgrade prompt's target. */
export function nextPlanAfter(tier: Tier): Plan | null {
  const at = PLAN_ORDER.indexOf(tier);
  const next = PLAN_ORDER[at + 1];
  return next ? PLANS[next] : null;
}

export function hasCapability(plan: Plan, capability: PlanCapability): boolean {
  return plan.capabilities.includes(capability);
}
