import type { IconName } from '@/components/ui/Icon';
import type { MessageKey, Params } from '@/lib/messages';
import type { StudioView } from '@/lib/studio/derive';
import { derivePlan } from '@/lib/studio/opportunities';

/**
 * ════════════════════════════════════════════════════════════════════════════
 *  The hero's ticker lines — the workspace, said one sentence at a time.
 * ════════════════════════════════════════════════════════════════════════════
 *
 * The hero already answers "is anything broken" (the alert state) and "what did
 * the factory make" (the recent-video card). Neither answers the quieter
 * question a dashboard is actually for: *what is true about this workspace right
 * now.* That answer is spread across five screens — the plan, the goal, the
 * output, the platforms, the settings — and a reader has to visit all five to
 * assemble it.
 *
 * So it is assembled here, as a rolling line of one-sentence facts.
 *
 * ## Three rules, and the first one is the whole point
 *
 * **1 — every line is derived, and a line that has no data does not exist.**
 * There is no template with a blank in it. `hl.today` is emitted only when
 * something was published today; `hl.goalAhead` only when a goal row exists.
 * A ticker that pads itself to a fixed length has to invent, and an invented
 * number beside four real ones costs the reader all five.
 *
 * **2 — keys and parameters, never sentences.** Same reason as `Alert` in
 * `derive.ts`: a pure function that formats Arabic can only ever speak Arabic,
 * and this feeds the most visible surface in the product. Parameters whose value
 * is itself a message key (`set.level.auto`) are resolved by the translator, so
 * a line can name a setting without holding the word for it.
 *
 * **3 — the order is interleaved, not concatenated.** Five builders each return
 * their own list and the results are dealt round-robin, so the reader never
 * receives four consecutive output statistics followed by four settings. A
 * ticker's whole value is that consecutive lines are about different things;
 * grouping them by source turns it back into five lists nobody asked for.
 *
 * Pure by construction — it takes the request-scoped snapshot and returns a
 * value. Every elapsed quantity it uses was already measured against the pinned
 * instant inside `derive.ts`.
 */

/** which screen a line came from — it drives the icon and the route, not the copy */
export type HeadlineKind = 'plan' | 'goal' | 'output' | 'reach' | 'setup';

export type Headline = {
  /** stable across renders: it addresses the statement, not the value */
  id: string;
  kind: HeadlineKind;
  icon: IconName;
  textKey: MessageKey;
  params?: Params;
  /** where the sentence is explained in full — every line goes somewhere real */
  href: string;
};

/* ── الفرص · the customer's plan ─────────────────────────────────────────── */

function planLines(view: StudioView): Headline[] {
  const plan = derivePlan(view);
  const out: Headline[] = [];

  /* `next` is null only when the whole ladder is done, which is a different
     sentence — not an absent one. */
  out.push(
    plan.next
      ? {
          id: 'plan-next',
          kind: 'plan',
          icon: 'spark',
          textKey: 'hl.planNext',
          params: { title: plan.next.title },
          href: '/opportunities',
        }
      : {
          id: 'plan-done',
          kind: 'plan',
          icon: 'check-circle',
          textKey: 'hl.planDone',
          params: { n: plan.total },
          href: '/opportunities',
        },
  );

  out.push({
    id: 'plan-progress',
    kind: 'plan',
    icon: 'goals',
    textKey: 'hl.planProgress',
    params: { done: plan.doneCount, total: plan.total },
    href: '/opportunities',
  });

  /* The plan is generic until the customer has described the project. Saying so
     is the only way the reader learns that filling the profile changes it. */
  if (!plan.personalised) {
    out.push({
      id: 'plan-generic',
      kind: 'plan',
      icon: 'edit',
      textKey: 'hl.planGeneric',
      href: '/profile',
    });
  }

  return out;
}

/* ── الرؤية · goals and the written insight ──────────────────────────────── */

function goalLines(view: StudioView): Headline[] {
  const out: Headline[] = [];

  for (const g of view.goals.slice(0, 2)) {
    out.push({
      id: `goal-${g.goal.id}`,
      kind: 'goal',
      icon: g.ahead ? 'trending-up' : 'trending-down',
      textKey: g.ahead ? 'hl.goalAhead' : 'hl.goalBehind',
      params: {
        label: g.goal.labelKey,
        done: g.achieved,
        target: g.goal.target,
        expected: g.expected,
        days: g.daysLeft,
      },
      href: '/goals',
    });
  }

  /* The best hour is only a fact once it has been measured. `isDefault` means the
     Egyptian fallback window is in play, and a fallback presented as an insight
     is the exact failure this module refuses. */
  const best = view.bestTime.top[0];
  if (best && !view.bestTime.isDefault) {
    out.push({
      id: 'best-hour',
      kind: 'goal',
      icon: 'clock',
      textKey: 'hl.bestHour',
      params: { hour: `${String(best.hour).padStart(2, '0')}:00`, n: view.bestTime.samples },
      href: '/analytics',
    });
  }

  return out;
}

/* ── الإحصائيات · what the factory produced ──────────────────────────────── */

function outputLines(view: StudioView): Headline[] {
  const out: Headline[] = [];
  const p = view.publishing;

  if (p.publishedClips > 0) {
    out.push({
      id: 'published',
      kind: 'output',
      icon: 'library',
      textKey: 'hl.published',
      params: { n: p.publishedClips },
      href: '/content',
    });
  }

  /* Month over month is only meaningful once one of the two windows has rows.
     Both empty is "nothing published yet", which the line above already covers. */
  if (p.monthToDate > 0 || p.previousMonthToDate > 0) {
    out.push({
      id: 'month-delta',
      kind: 'output',
      icon: p.monthDelta < 0 ? 'trending-down' : 'trending-up',
      textKey: p.monthDelta > 0 ? 'hl.monthUp' : p.monthDelta < 0 ? 'hl.monthDown' : 'hl.monthFlat',
      params: { n: p.monthToDate, d: Math.abs(p.monthDelta) },
      href: '/analytics',
    });
  }

  if (view.todayCount > 0) {
    out.push({
      id: 'today',
      kind: 'output',
      icon: 'calendar',
      textKey: 'hl.today',
      params: { n: view.todayCount },
      href: '/calendar',
    });
  }

  if (view.clips.counts.draft > 0) {
    out.push({
      id: 'drafts',
      kind: 'output',
      icon: 'layers',
      textKey: 'hl.drafts',
      params: { n: view.clips.counts.draft },
      href: '/pipeline',
    });
  }

  if (view.clips.counts.approved > 0) {
    out.push({
      id: 'approved',
      kind: 'output',
      icon: 'check-circle',
      textKey: 'hl.approved',
      params: { n: view.clips.counts.approved },
      href: '/pipeline',
    });
  }

  if (view.clips.total > 0 && view.clips.averageVirality > 0) {
    out.push({
      id: 'virality',
      kind: 'output',
      icon: 'gauge',
      textKey: 'hl.virality',
      params: { n: view.clips.averageVirality },
      href: '/content',
    });
  }

  if (view.sources.done.length > 0) {
    out.push({
      id: 'sources',
      kind: 'output',
      icon: 'film',
      textKey: 'hl.sources',
      params: { n: view.sources.done.length, clips: view.clips.total },
      href: '/studio',
    });
  }

  return out;
}

/* ── الاتصال بالمنصات ────────────────────────────────────────────────────── */

function reachLines(view: StudioView): Headline[] {
  const out: Headline[] = [];
  const c = view.connections;

  out.push(
    c.connected.length === 0
      ? {
          id: 'no-connections',
          kind: 'reach',
          icon: 'unlink',
          textKey: 'hl.noConnections',
          href: '/connections',
        }
      : {
          id: 'connected',
          kind: 'reach',
          icon: 'link',
          textKey: 'hl.connected',
          params: { n: c.connected.length, total: c.all.length },
          href: '/connections',
        },
  );

  /* The platform that carried the most posts. It is a fact about reach, not a
     ranking — so it is emitted only when something was actually published. */
  const top = [...view.publishing.perPlatform].sort((a, b) => b.posts - a.posts)[0];
  if (top && top.posts > 0) {
    out.push({
      /* `platform-top`, not `top-platform`: the dead-class detector scans every
         string literal in `app/src` and `top-` is a real utility prefix, so the
         obvious name reads to it as a Tailwind class that emits no CSS. Cheaper
         to name it the other way round than to teach the gate about ids. */
      id: 'platform-top',
      kind: 'reach',
      icon: 'platforms',
      textKey: 'hl.topPlatform',
      params: { name: top.labelKey, n: top.posts },
      href: '/analytics',
    });
  }

  if (view.publishing.scheduledCount > 0) {
    out.push({
      id: 'scheduled',
      kind: 'reach',
      icon: 'clock',
      textKey: 'hl.scheduled',
      params: { n: view.publishing.scheduledCount },
      href: '/calendar',
    });
  }

  /* A platform that is connected and has never received a post is capacity the
     owner is paying attention for and not using. */
  const dark = c.connected.length - view.publishing.perPlatform.filter((p) => p.posts > 0).length;
  if (dark > 0) {
    out.push({
      id: 'dark-platforms',
      kind: 'reach',
      icon: 'eye',
      textKey: 'hl.dark',
      params: { n: dark },
      href: '/analytics',
    });
  }

  return out;
}

/* ── الإعدادات · and the automation that obeys them ──────────────────────── */

const LEVEL_KEY = {
  manual: 'set.level.manual',
  review: 'set.level.review',
  auto: 'set.level.auto',
} as const satisfies Record<string, MessageKey>;

function setupLines(view: StudioView): Headline[] {
  const out: Headline[] = [];
  const s = view.data.settings;

  out.push({
    id: 'automation-level',
    kind: 'setup',
    icon: 'sliders',
    textKey: 'hl.automation',
    params: { level: LEVEL_KEY[s.automationLevel] },
    href: '/settings',
  });

  /* The one publishing number that is genuinely enforced server-side, paired with
     what has been spent against it today — a limit with no consumption beside it
     is trivia. */
  out.push({
    id: 'daily-limit',
    kind: 'setup',
    icon: 'shield',
    textKey: 'hl.dailyLimit',
    params: { n: s.dailyPostLimit, used: view.todayCount },
    href: '/settings',
  });

  out.push(
    view.automation.online
      ? {
          id: 'n8n-live',
          kind: 'setup',
          icon: 'automations',
          textKey: view.automation.failedRuns > 0 ? 'hl.n8nDegraded' : 'hl.n8nLive',
          params: { n: view.automation.failedRuns },
          href: '/connections',
        }
      : {
          id: 'n8n-offline',
          kind: 'setup',
          icon: 'automations',
          textKey: view.data.n8n.connected ? 'hl.n8nNoWorkflow' : 'hl.n8nOffline',
          href: '/connections',
        },
  );

  if (s.timezone) {
    out.push({
      id: 'timezone',
      kind: 'setup',
      icon: 'globe',
      textKey: 'hl.timezone',
      params: { tz: s.timezone },
      href: '/settings',
    });
  }

  return out;
}

/* ── dealt round-robin ───────────────────────────────────────────────────── */

const ORDER: HeadlineKind[] = ['plan', 'goal', 'output', 'reach', 'setup'];

/**
 * One flat list, ordered so that consecutive lines come from different screens.
 *
 * Deals one line from each builder per round and stops when a whole round adds
 * nothing — so a workspace with a single non-empty category still produces a
 * ticker, and a full one produces a genuinely mixed reading order.
 */
export function deriveHeadlines(view: StudioView): Headline[] {
  const buckets: Record<HeadlineKind, Headline[]> = {
    plan: planLines(view),
    goal: goalLines(view),
    output: outputLines(view),
    reach: reachLines(view),
    setup: setupLines(view),
  };

  const out: Headline[] = [];
  for (let round = 0; ; round += 1) {
    let dealt = false;
    for (const kind of ORDER) {
      const line = buckets[kind][round];
      if (line === undefined) continue;
      out.push(line);
      dealt = true;
    }
    if (!dealt) return out;
  }
}
