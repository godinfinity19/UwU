import type { IconName } from '@/components/ui/Icon';
import type { Tone } from '@/components/ui/Pill';
import type { StudioView } from '@/lib/studio/derive';
import type { ContentProfile } from '@/lib/types';

/**
 * The customer's plan.
 *
 * ## Why this replaces the rules engine
 *
 * The previous `OPPORTUNITY_RULES` fired only on conditions that require data to
 * already exist — three approved clips, a goal row, fourteen days of publishing
 * history. A workspace that has just been created matches none of them, so the
 * screen told the customer with the most to do that every rule was quiet and
 * nothing needed doing. The one person who needed a plan was handed a blank page.
 *
 * The second defect was quieter and worse: the customer's own answers were loaded
 * from the database, validated, rendered on the profile form — and read by nothing.
 * The whole derivation layer contained zero references to `profile`, so a stated
 * goal, audience, weekly cadence and monthly budget existed as decoration.
 *
 * So this module is not a rule engine with more rules. It is a **ladder**, and it
 * has two properties the engine could not have:
 *
 *  1. **It is never empty.** Every step exists for every workspace, at all times.
 *     What changes is each step's `state` — a workspace with nothing set up sees
 *     the setup path; one that publishes daily sees its setup steps as done and
 *     its growth steps as the live work.
 *  2. **It is theirs.** The steps read `profile`, so the reasons are observations
 *     about this customer — "you wrote 5 per week, the real rate is 1.5" — not
 *     restatements of a row count. A number the owner never chose is not a reason.
 *
 * Pure by construction: it takes the request-scoped snapshot and returns a value.
 * No I/O, no clock — every elapsed quantity it needs (days left on a goal, hours
 * left on a token) was already measured against the pinned instant in `derive.ts`.
 */

/* ── the shape ───────────────────────────────────────────────────────────── */

/** setup gets you a working machine · production gets you output · growth gets you scale */
export type PlanStage = 'setup' | 'production' | 'growth';

/**
 * `blocked` always names what blocks it. A step that says "not yet" without
 * saying why is the same dead end as a disabled button with no tooltip.
 */
export type PlanState = 'done' | 'ready' | 'blocked';

export type PlanStep = {
  /** stable across renders and across workspaces — it addresses the step, not a result */
  id: string;
  stage: PlanStage;
  title: string;
  /** one line, in the customer's own terms */
  reason: string;
  href: string;
  cta: string;
  state: PlanState;
  /** required whenever `state === 'blocked'`, null otherwise */
  blocker: string | null;
  needs: string[];
  /** how many unfinished steps this one stands in front of — the ordering key */
  unblocks: number;
};

/** one profile answer the plan was derived from, and whether it was ever given */
export type PlanFact = { label: string; value: string; filled: boolean };

export type CustomerPlan = {
  steps: PlanStep[];
  /** the first actionable step, or null when the whole ladder is done */
  next: PlanStep | null;
  doneCount: number;
  total: number;
  headline: string;
  basis: PlanFact[];
  /** false while the plan is still generic, because the customer has not described the project */
  personalised: boolean;
};

export const STAGE_TITLE: Record<PlanStage, string> = {
  setup: 'Setup',
  production: 'Production',
  growth: 'Growth',
};

export const STAGE_LEDE: Record<PlanStage, string> = {
  setup: 'What gets the machine ready to run.',
  production: 'What turns the machine into published clips.',
  growth: 'What brings your pace and cost in line with the targets you set.',
};

export const STAGE_ICON: Record<PlanStage, IconName> = {
  setup: 'link',
  production: 'film',
  growth: 'trending-up',
};

export const STATE_TONE: Record<PlanState, Tone> = {
  done: 'ok',
  ready: 'info',
  blocked: 'muted',
};

export const STATE_LABEL: Record<PlanState, string> = {
  done: 'Done',
  ready: 'Start now',
  blocked: 'Blocked',
};

export const STATE_ICON: Record<PlanState, IconName> = {
  done: 'check-circle',
  ready: 'play',
  blocked: 'lock',
};

/* ── the facts the steps read ────────────────────────────────────────────── */

/**
 * The pipeline cuts three clips out of every source video, and that number is
 * frozen in the n8n workflow — so it is what turns a stated weekly cadence into a
 * number of source videos the customer has to feed in.
 */
const CLIPS_PER_SOURCE = 3;

/** two weeks of stock is the smallest buffer that survives one bad week */
const COVER_WEEKS = 2;

type Facts = {
  profile: ContentProfile;
  described: boolean;
  statedPerWeek: number;
  actualPerWeek: number;
  cadenceGap: number;
  stock: number;
  weeksOfCover: number;
  connected: number;
  drafts: number;
  approved: number;
  totalClips: number;
  /** at least one clip has left `draft` — the human review step has happened once */
  reviewed: boolean;
  publishedClips: number;
  sources: number;
  processedSources: number;
  goalCount: number;
  goalLine: string;
  budgetUsd: number;
  ceilingUsd: number;
  spentUsd: number;
  expiring: { count: number; days: number } | null;
  n8nConnected: boolean;
  workflowInstalled: boolean;
};

const filled = (s: string): boolean => s.trim().length > 0;

function factsFrom(view: StudioView): Facts {
  const profile = view.data.profile;
  const statedPerWeek = Math.max(1, profile.cadencePerWeek);

  /* Distinct clips published per day for fourteen days — the same buckets the
     trend chart draws, so the plan and the chart cannot disagree. */
  const publishedInFortnight = view.kpiSeries.publishedClips.reduce((a, b) => a + b, 0);
  const actualPerWeek = Math.round((publishedInFortnight / 2) * 10) / 10;

  const stock = view.clips.counts.draft + view.clips.counts.approved + view.clips.counts.scheduled;

  /* Only the tokens that will NOT renew themselves. One that rotates on use is
     not the customer's problem and must not be put on their plan. */
  const manualExpiry = view.connections.health
    .filter((h) => h.urgent && !h.willAutoRenew && h.hoursLeft !== null)
    .map((h) => h.hoursLeft ?? 0);

  const behind = view.goals.find((g) => !g.ahead && g.daysLeft > 0);
  const lead = view.goals[0];

  return {
    profile,
    described: filled(profile.domain) && filled(profile.mainGoal) && filled(profile.audience),
    statedPerWeek,
    actualPerWeek,
    cadenceGap: Math.max(0, Math.round((statedPerWeek - actualPerWeek) * 10) / 10),
    stock,
    weeksOfCover: Math.floor(stock / statedPerWeek),
    connected: view.connections.connected.length,
    drafts: view.clips.counts.draft,
    approved: view.clips.counts.approved,
    totalClips: view.clips.total,
    reviewed: view.clips.total - view.clips.counts.draft > 0,
    publishedClips: view.publishing.publishedClips,
    sources: view.sources.all.length,
    processedSources: view.sources.done.length,
    goalCount: view.goals.length,
    goalLine: behind
      ? `Behind pace: ${behind.achieved} of ${behind.expected} expected, ${behind.daysLeft}d left.`
      : lead
        ? `Active goal: ${lead.achieved} of ${lead.goal.target}, ${lead.daysLeft}d left.`
        : '',
    budgetUsd: profile.monthlyBudgetUsd,
    ceilingUsd: Math.round(view.costs.ceilingUsd),
    spentUsd: Math.round(view.costs.actualUsd),
    expiring:
      manualExpiry.length > 0
        ? { count: manualExpiry.length, days: Math.max(0, Math.round(Math.min(...manualExpiry) / 24)) }
        : null,
    n8nConnected: view.data.n8n.connected,
    workflowInstalled: view.data.n8n.workflowInstalled,
  };
}

/* ── the ladder ──────────────────────────────────────────────────────────── */

type StepOutput = {
  title: string;
  reason: string;
  done: boolean;
  /** a precondition of this step alone — dependencies are derived, not written */
  blocker?: string;
};

type StepSpec = {
  id: string;
  stage: PlanStage;
  needs: string[];
  href: string;
  cta: string;
  build: (f: Facts) => StepOutput;
};

/**
 * Declared in the order the work actually happens. The rendered order is derived
 * from the dependency graph below, not from this array — but a reader of the
 * source should still be able to follow the path from an empty workspace to a
 * running one.
 */
const SPECS: StepSpec[] = [
  {
    id: 'plan-profile',
    stage: 'setup',
    needs: [],
    href: '/profile',
    cta: 'Open Content Profile',
    build: (f) => ({
      title: 'Define your project in the Content Profile',
      reason: f.described
        ? `Your niche is "${f.profile.domain}" and your goal is "${f.profile.mainGoal}" — every step below is measured against these two lines.`
        : 'The entire plan is built around your niche, goal, and audience, none of which are filled in yet — so recommendations remain generic.',
      done: f.described,
    }),
  },
  {
    id: 'plan-n8n',
    stage: 'setup',
    needs: [],
    href: '/connections',
    cta: 'Open Connections',
    build: (f) => ({
      title: 'Connect n8n to the dashboard',
      reason: f.n8nConnected
        ? 'The automation engine is connected and executes every workflow run.'
        : 'No automation engine is connected, so videos cannot be turned into clips.',
      done: f.n8nConnected,
    }),
  },
  {
    id: 'plan-workflow',
    stage: 'setup',
    needs: ['plan-n8n'],
    href: '/connections',
    cta: 'Install workflow',
    build: (f) => ({
      title: 'Install the production workflow in n8n',
      reason: f.workflowInstalled
        ? 'Production workflow installed: download, moment selection, vertical crop, and draft creation.'
        : 'Connecting n8n alone is not enough; the workflow is what cuts long videos into vertical clips.',
      done: f.workflowInstalled,
    }),
  },
  {
    id: 'plan-platform',
    stage: 'setup',
    needs: [],
    href: '/connections',
    cta: 'Connect platform',
    build: (f) => ({
      title: 'Connect at least one publishing platform',
      reason:
        f.connected > 0
          ? `${f.connected} connected platform(s) ready for publishing.`
          : 'No platform is connected, so produced clips have nowhere to be published.',
      done: f.connected > 0,
    }),
  },
  {
    id: 'plan-source',
    stage: 'production',
    needs: ['plan-workflow'],
    href: '/studio',
    cta: 'Open Studio',
    build: (f) => ({
      title: 'Add your first source video',
      reason:
        f.sources > 0
          ? `Added videos: ${f.sources}, processed: ${f.processedSources}.`
          : 'There are no long-form videos in the Studio yet, and all production starts here.',
      done: f.sources > 0,
    }),
  },
  {
    id: 'plan-review',
    stage: 'production',
    needs: ['plan-source'],
    href: '/pipeline',
    cta: 'Open Pipeline',
    build: (f) => ({
      title: 'Review clips and approve what is ready to publish',
      reason: f.reviewed
        ? `Drafts currently awaiting your decision: ${f.drafts}.`
        : `Drafts awaiting your decision: ${f.drafts}. Human review is the first rule of this system: nothing publishes without your approval.`,
      done: f.reviewed,
      blocker: f.totalClips === 0 ? 'The pipeline has not produced any clips yet; wait for the first run to finish.' : undefined,
    }),
  },
  {
    id: 'plan-publish',
    stage: 'production',
    needs: ['plan-platform', 'plan-review'],
    href: '/pipeline',
    cta: 'Publish a clip',
    build: (f) => ({
      title: 'Publish your first clip',
      reason:
        f.publishedClips > 0
          ? `Clips published so far: ${f.publishedClips}.`
          : `Approved clips ready to publish now: ${f.approved}. A clip sitting in the dashboard delivers no value until published.`,
      done: f.publishedClips > 0,
    }),
  },
  {
    id: 'plan-goal',
    stage: 'growth',
    needs: [],
    href: '/goals',
    cta: 'Set a goal',
    build: (f) => ({
      title: 'Turn your goal into a measurable target',
      reason:
        f.goalCount > 0
          ? f.goalLine
          : filled(f.profile.mainGoal)
            ? `Your stated goal "${f.profile.mainGoal}" has no numeric target underneath it, so there is no way to tell if you are ahead or behind.`
            : 'No numeric goal is set for this period, so progress cannot be measured.',
      done: f.goalCount > 0,
    }),
  },
  {
    id: 'plan-supply',
    stage: 'growth',
    needs: ['plan-workflow'],
    href: '/studio',
    cta: 'Process new video',
    build: (f) => {
      const need = Math.max(0, f.statedPerWeek * COVER_WEEKS - f.stock);
      return {
        title: 'Build enough clip inventory to cover your cadence',
        reason:
          need === 0
            ? `Ready inventory is ${f.stock} clip(s), covering ${f.weeksOfCover} week(s) at your target cadence (${f.statedPerWeek}/week).`
            : `Your target cadence of ${f.statedPerWeek}/week will exhaust current inventory (${f.stock} clip(s)) in under two weeks. Process ${Math.ceil(need / CLIPS_PER_SOURCE)} more source video(s).`,
        done: need === 0,
      };
    },
  },
  {
    id: 'plan-cadence',
    stage: 'growth',
    needs: ['plan-publish'],
    href: '/calendar',
    cta: 'Open Calendar',
    build: (f) => ({
      title: `Raise publishing cadence to ${f.statedPerWeek}/week`,
      reason:
        f.cadenceGap === 0
          ? `Actual cadence is ${f.actualPerWeek}/week, meeting or exceeding your target (${f.statedPerWeek}).`
          : `You set a target of ${f.statedPerWeek}/week in your profile, while actual output over the last two weeks is ${f.actualPerWeek}. Gap: ${f.cadenceGap} clip(s)/week.`,
      done: f.cadenceGap === 0,
    }),
  },
  {
    id: 'plan-coverage',
    stage: 'growth',
    needs: ['plan-publish'],
    href: '/connections',
    cta: 'Connect second platform',
    build: (f) => ({
      title: 'Expand publishing to a second platform',
      reason:
        f.connected > 1
          ? `Publishing across ${f.connected} platforms, with each clip measured per platform.`
          : filled(f.profile.audience)
            ? `You publish on one platform, and your audience ("${f.profile.audience}") is not all in one place.`
            : 'You publish on a single platform, capping your reach regardless of production volume.',
      done: f.connected > 1,
    }),
  },
  {
    id: 'plan-budget',
    stage: 'growth',
    needs: [],
    href: '/tools',
    cta: 'Review tools',
    build: (f) => {
      if (f.budgetUsd === 0) {
        return {
          title: 'Set your monthly budget',
          reason: 'No monthly budget is set in your profile, so tool costs cannot be evaluated against a target.',
          done: false,
        };
      }
      const over = f.ceilingUsd > f.budgetUsd;
      return {
        title: 'Align your tool stack cost with your budget',
        reason: over
          ? `Your active tool ceiling is $${f.ceilingUsd}/mo against a stated budget of $${f.budgetUsd}/mo. Actual spend so far: $${f.spentUsd}.`
          : `Actual spend is $${f.spentUsd} and ceiling is $${f.ceilingUsd}, both within your stated budget ($${f.budgetUsd}/mo).`,
        done: !over,
      };
    },
  },
  {
    id: 'plan-token',
    stage: 'growth',
    needs: ['plan-platform'],
    href: '/connections',
    cta: 'Renew access',
    build: (f) => ({
      title: 'Renew accounts that do not auto-refresh',
      reason: f.expiring
        ? `${f.expiring.count} account(s) expire ${f.expiring.days === 0 ? 'in under a day' : `in ${f.expiring.days} day(s)`} without auto-renewal — expiration stops publishing without warning.`
        : 'No connected accounts are close to expiring.',
      /* «no account is expiring» is only true once an account exists — otherwise
         this would read as done on a workspace that has connected nothing. */
      done: f.connected > 0 && f.expiring === null,
    }),
  },
];

/* ── derivation ──────────────────────────────────────────────────────────── */

const DEPENDS_ON = 'Depends on';

/**
 * Every unfinished step that sits behind this one, directly or through another
 * step. Counting the transitive set is what makes the ordering mean "unblocks the
 * most" rather than "has the most immediate children".
 */
function unblockedBy(id: string, doneById: Map<string, boolean>): number {
  const reached = new Set<string>();
  const walk = (target: string): void => {
    for (const spec of SPECS) {
      if (reached.has(spec.id) || !spec.needs.includes(target)) continue;
      reached.add(spec.id);
      walk(spec.id);
    }
  };
  walk(id);
  return [...reached].filter((x) => doneById.get(x) === false).length;
}

const STATE_ORDER: Record<PlanState, number> = { ready: 0, blocked: 1, done: 2 };

export function derivePlan(view: StudioView): CustomerPlan {
  const facts = factsFrom(view);
  const built = SPECS.map((spec) => ({ spec, out: spec.build(facts) }));
  const doneById = new Map(built.map((b) => [b.spec.id, b.out.done]));
  const titleById = new Map(built.map((b) => [b.spec.id, b.out.title]));

  const steps: PlanStep[] = built.map(({ spec, out }) => {
    const missing = spec.needs.filter((n) => doneById.get(n) === false);
    const firstMissing = missing[0];
    /* A dependency outranks the step's own precondition: telling someone to wait
       for clips when they have not installed the workflow sends them to the wrong
       screen. */
    const blocker =
      firstMissing !== undefined ? `${DEPENDS_ON}: ${titleById.get(firstMissing) ?? firstMissing}` : (out.blocker ?? null);

    return {
      id: spec.id,
      stage: spec.stage,
      title: out.title,
      reason: out.reason,
      href: spec.href,
      cta: spec.cta,
      state: out.done ? 'done' : blocker !== null ? 'blocked' : 'ready',
      blocker: out.done ? null : blocker,
      needs: spec.needs,
      unblocks: unblockedBy(spec.id, doneById),
    };
  });

  /* Ordered by consequence: what can be started now, heaviest first. Declaration
     order only breaks ties, so the ladder re-sorts itself as work lands instead of
     staying in the order somebody typed it. */
  const order = new Map(steps.map((s, i) => [s.id, i]));
  const sorted = [...steps].sort(
    (a, b) =>
      STATE_ORDER[a.state] - STATE_ORDER[b.state] ||
      b.unblocks - a.unblocks ||
      (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0),
  );

  const doneCount = steps.filter((s) => s.state === 'done').length;

  return {
    steps: sorted,
    next: sorted.find((s) => s.state === 'ready') ?? null,
    doneCount,
    total: steps.length,
    headline: headlineFor(facts, doneCount, steps.length),
    basis: basisOf(facts),
    personalised: facts.described,
  };
}

function headlineFor(f: Facts, doneCount: number, total: number): string {
  if (!f.described) {
    return 'This is a starter plan for now: fill in your niche, goal, and audience in the Content Profile to tailor every step to your workspace.';
  }
  if (doneCount === total) {
    return `All plan steps complete: actual cadence is ${f.actualPerWeek}/week vs. ${f.statedPerWeek} target, with inventory covering ${f.weeksOfCover} week(s).`;
  }
  return `Plan tailored to your goal "${f.profile.mainGoal}" at ${f.statedPerWeek}/week. Completed ${doneCount} of ${total}.`;
}

const NOT_WRITTEN = 'Not set';

/** the four profile answers the steps above actually read — nothing else is claimed */
function basisOf(f: Facts): PlanFact[] {
  return [
    { label: 'Main goal', value: f.profile.mainGoal || NOT_WRITTEN, filled: filled(f.profile.mainGoal) },
    { label: 'Audience', value: f.profile.audience || NOT_WRITTEN, filled: filled(f.profile.audience) },
    { label: 'Target cadence', value: `${f.statedPerWeek}/week`, filled: true },
    {
      label: 'Monthly budget',
      value: f.budgetUsd > 0 ? `$${f.budgetUsd}` : NOT_WRITTEN,
      filled: f.budgetUsd > 0,
    },
  ];
}
