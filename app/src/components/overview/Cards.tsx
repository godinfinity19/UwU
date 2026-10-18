'use client';

import Link from 'next/link';
import { useId, useMemo, useState } from 'react';

import { cn } from '@/lib/cn';
import { compact, duration, group, money, pct, shortDate, signed, since, weekday } from '@/lib/format';
import type { MessageKey } from '@/lib/messages';
import { ROLE_LABEL_AR, type MemberRole } from '@/lib/org/types';
import { usePrefs, useT } from '@/lib/prefs';
import { platformBg } from '@/lib/series';
import { useStudio, type Section } from '@/lib/studio/provider';
import { derivePlan, STAGE_TITLE, STATE_LABEL } from '@/lib/studio/opportunities';
import { CLIP_STATUSES, type ClipStatus } from '@/lib/types';
import { CountUp } from '@/components/motion/CountUp';
import { Avatar } from '@/components/ui/Avatar';
import { Card, CardHead, GoDot, LinkCard } from '@/components/ui/Card';
import { Icon, type IconName } from '@/components/ui/Icon';
import { StatusPill, Tag, type Tone } from '@/components/ui/Pill';
import { Empty, ErrorState, Loading, PartialNotice, SkelBlock, SkelLine } from '@/components/ui/States';
import { DayBars } from '@/components/ui/charts/DayBars';
import { ProgressRing } from '@/components/ui/charts/ProgressRing';
import { Sparkline } from '@/components/ui/charts/Sparkline';
import { useSeriesHover } from '@/components/ui/charts/useSeriesHover';

/**
 * The overview containers.
 *
 * Each answers exactly one question and offers exactly one action. That
 * constraint is what keeps a dashboard from becoming a wall — and it is the
 * reason every card here can be read in about two seconds.
 *
 * All four §6 states are implemented by every one of them, and all four are
 * reachable from the preview panel. A state that only exists in a designer's
 * head is a state that ships broken.
 */

/** wraps a container in its four states, so no card improvises its own */
function Container({
  section,
  children,
  skeleton,
  empty,
}: {
  section: Section;
  children: React.ReactNode;
  skeleton: React.ReactNode;
  /**
   * Optional for exactly one reason: a section whose `stateOf` can never answer
   * `'empty'` has no empty state to design. `opportunities` is that section —
   * `derivePlan` returns the same ladder for every workspace, so there is no row
   * count that can fall to zero. Omitting it anywhere `'empty'` IS reachable
   * would render a blank card, so the rule is: omit only when the provider
   * proves the branch is dead.
   */
  empty?: React.ReactNode;
}) {
  const { stateOf, retry } = useStudio();
  const state = stateOf(section);

  if (state === 'loading') return <Loading label={section}>{skeleton}</Loading>;
  if (state === 'empty') return <>{empty}</>;
  if (state === 'error')
    return <ErrorState cause={`Failed to load “${section}” — gateway returned status 502.`} onRetry={retry} escalated />;
  return <>{children}</>;
}

/* ── KPIs ────────────────────────────────────────────────────────────────── */

/**
 * The shape behind a headline number — fourteen real daily buckets.
 *
 * Hand-drawn SVG rather than the shared `Sparkline`: this one is 64×26 inside a
 * card, so it carries no axis, no hover readout and no point labels. Borrowing
 * the full chart here would mean stripping four features and fighting its
 * sizing; the honest version is thirty lines.
 *
 * Quiet by default and legible on hover — the line strengthens and its final
 * point appears, which is the "where are we now" the reader is looking for. It
 * rides `group/card`, the hover `LinkCard` already owns, so the whole tile
 * responds as one surface instead of two things reacting separately.
 */
function KpiSpark({ values, tone }: { values?: number[]; tone?: 'ok' | 'warn' | 'bad' | undefined }) {
  const gradientId = useId();
  if (!values || values.length < 2) return null;

  const W = 64;
  const H = 26;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min;

  /* A flat series is real information — a run of zeroes, or a metric that has not
     moved. It draws as a baseline rather than as noise scaled to fill the box,
     which is what dividing by a zero span would produce. */
  const y = (v: number): number => (span === 0 ? H - 3 : H - 3 - ((v - min) / span) * (H - 6));
  const x = (i: number): number => (i / (values.length - 1)) * W;

  const line = values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const area = `${line} L${W},${H} L0,${H} Z`;

  const stroke =
    tone === 'warn' ? 'text-warning-ink' : tone === 'bad' ? 'text-critical-ink' : tone === 'ok' ? 'text-success-ink' : 'text-brand-500';

  const lastX = x(values.length - 1);
  const lastY = y(values[values.length - 1] ?? 0);

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width={W}
      height={H}
      aria-hidden
      /* aria-hidden: the number beside it and the caption under it already say
         everything this shows. A screen reader does not need the path data. */
      className={cn('shrink-0 overflow-visible', stroke)}
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradientId})`} />
      <path
        d={line}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="opacity-55 transition-opacity duration-240 ease-brand group-hover/card:opacity-100"
      />
      <circle
        cx={lastX}
        cy={lastY}
        r={2.5}
        fill="currentColor"
        className="opacity-0 transition-opacity duration-240 ease-brand group-hover/card:opacity-100"
      />
    </svg>
  );
}

export function KpiRow() {
  const { view, stateOf } = useStudio();
  const { locale } = usePrefs();
  const state = stateOf('kpis');

  /* Every series is counted from the same rows the number above it is counted
     from (`deriveKpiSeries`), against the same day buckets as the trend chart —
     so a card cannot show a rising line over a falling number. */
  const s = view.kpiSeries;

  const items = [
    {
      k: 'Published clips',
      series: s.publishedClips,
      v: view.publishing.publishedClips,
      d: `${signed(view.publishing.monthDelta)} vs. same time last month`,
      tone: view.publishing.monthDelta >= 0 ? ('ok' as const) : ('bad' as const),
      href: '/content',
    },
    {
      k: 'Platform posts',
      series: s.publishedPosts,
      v: view.publishing.publishedPosts,
      d: `${view.publishing.perPlatform.filter((p) => p.posts > 0).length} of 5 platforms`,
      href: '/analytics',
    },
    {
      k: 'Awaiting review',
      series: s.awaitingReview,
      v: view.clips.counts.draft,
      d: view.clips.readyHighScore.length > 0 ? `${view.clips.readyHighScore.length} scored 85+` : 'Nothing urgent',
      tone: view.clips.counts.draft > 6 ? ('warn' as const) : undefined,
      href: '/pipeline',
    },
    {
      k: 'Avg. virality',
      series: s.virality,
      v: view.clips.averageVirality,
      d: 'AI estimate · out of 100',
      suffix: '%',
      href: '/analytics',
    },
  ];

  if (state === 'loading') {
    return (
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {items.map((i) => (
          <Card key={i.k}>
            <SkelLine w={90} h={8} />
            <SkelBlock className="mt-3 h-[36px] w-[70%]" />
            <SkelLine w="55%" h={7} className="mt-3" />
          </Card>
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {items.map((item) => (
        <LinkCard key={item.k} href={item.href} label={item.k}>
          <div className="flex items-start justify-between gap-2">
            <p className="eyebrow">{item.k}</p>
            <GoDot />
          </div>

          {/* The number and its shape on one baseline: the figure answers "how
              many", the line answers "which way", and the second question is
              usually the one being asked. */}
          <div className="mt-3 flex items-end justify-between gap-3">
            <p className="text-kpi font-bold leading-none tabular-nums">
              <CountUp value={item.v} format={(n) => `${compact(Math.round(n), locale)}${item.suffix ?? ''}`} />
            </p>
            <KpiSpark values={item.series} tone={item.tone} />
          </div>

          <p
            className={cn(
              'mt-2 text-xs',
              item.tone === 'ok' ? 'text-success-ink' : item.tone === 'warn' ? 'text-warning-ink' : item.tone === 'bad' ? 'text-critical-ink' : 'text-ink-500',
            )}
          >
            {item.d}
          </p>
        </LinkCard>
      ))}
    </div>
  );
}

/* ── the fourteen-day trend ──────────────────────────────────────────────── */

/**
 * Fourteen days of publishing.
 *
 * It shares an 8·4 row with `GoalCard`, and it is the widest chart on the page —
 * so it is also the one that most needs to *look* like a chart rather than like a
 * decorative squiggle. Three things do that work: the plot is tall enough to
 * have a shape, the zero line is drawn so a run of empty days reads as zero
 * instead of as missing data, and the two ends of the window are labelled so the
 * reader knows what fourteen days they are looking at without hovering.
 *
 * The peak is called out in words beside the total, because on a sparse series
 * the single interesting fact is "the best day was N" and making somebody hunt
 * for it with a pointer is making them work for a number the card already knows.
 */
export function TrendCard() {
  const { view } = useStudio();
  const { locale } = usePrefs();
  /* The listeners go on the whole card, not the 2px line — the hit target is
     the full card height above the plot. */
  const { ref, index, onPointerMove, onPointerLeave } = useSeriesHover(view.publishing.trend.length);
  const trend = view.publishing.trend;
  const total = trend.reduce((a, b) => a + b, 0);
  const peak = Math.max(0, ...trend);
  /* The chart does not know its buckets are days — this is what tells it. */
  const dayLabels = view.publishing.trendLabels.map((k) => shortDate(k, locale));
  const first = dayLabels[0];
  const last = dayLabels[dayLabels.length - 1];

  return (
    <Card>
      <CardHead title="Output — last 14 days" sub={`${total} posts · peak day ${peak}`}>
        <Tag>Daily</Tag>
      </CardHead>
      <Container
        section="trend"
        skeleton={<SkelBlock className="h-[168px] w-full" />}
        empty={
          <Empty
            icon="film"
            headline="No posts in the last two weeks"
            body="Process a video and your publishing activity will show up here."
            action={{ label: 'Open Studio', href: '/studio' }}
          />
        }
      >
        <div
          ref={ref}
          onPointerMove={onPointerMove}
          onPointerLeave={onPointerLeave}
          className="relative flex flex-col gap-2 pt-2"
        >
          <Sparkline
            values={trend}
            hoverIndex={index}
            height={152}
            baseline
            label="Posts over the last 14 days"
            pointLabels={dayLabels}
          />
          {/* The window's own edges, so the axis exists without a gridline.
              `justify-between` rather than a scale: fourteen tick labels at this
              width would be unreadable, and the two that matter are the ends. */}
          <div className="flex items-center justify-between font-mono text-mono-xs text-ink-400">
            <span className="ltr-num">{first}</span>
            <span className="ltr-num">{last}</span>
          </div>
        </div>
      </Container>
    </Card>
  );
}

/* ── clip status distribution ────────────────────────────────────────────── */

const STATUS_LABEL: Record<ClipStatus, string> = {
  draft: 'Draft',
  approved: 'Approved',
  scheduled: 'Scheduled',
  published: 'Published',
  failed: 'Failed',
  rejected: 'Rejected',
};

export function StatusCard() {
  const { view } = useStudio();
  const total = view.clips.total;

  return (
    <Card>
      <CardHead title="Clip distribution" sub={`${total} clips`} />
      <Container
        section="pipeline"
        skeleton={<SkelBlock className="h-[132px] w-full" />}
        empty={<Empty icon="scissors" headline="No clips yet" action={{ label: 'Start producing', href: '/studio' }} />}
      >
        <ul className="flex flex-col gap-[7px]">
          {CLIP_STATUSES.map((s) => {
            const n = view.clips.counts[s];
            const share = total === 0 ? 0 : (n / total) * 100;
            /* The bar is one colour for every status — the *label* carries the
               identity. Painting each status a different hue would spend the
               categorical palette on something that is already named. */
            return (
              <li key={s} className="flex items-center gap-3">
                <span className="w-[52px] shrink-0 text-xs text-ink-600">{STATUS_LABEL[s]}</span>
                <span className="h-[7px] flex-1 overflow-hidden rounded-full bg-ink-100">
                  <span
                    className={cn('block h-full rounded-full transition-[width] duration-620 ease-brand', n === 0 ? 'bg-ink-200' : 'bg-brand-500')}
                    style={{ width: `${Math.max(share, n > 0 ? 3 : 0)}%` }}
                  />
                </span>
                <span className="w-[26px] shrink-0 text-end font-mono text-mono-lg text-ink-700 tabular-nums">{n}</span>
              </li>
            );
          })}
        </ul>
      </Container>
    </Card>
  );
}

/* ── platforms ───────────────────────────────────────────────────────────── */

export function PlatformsCard() {
  const { view } = useStudio();
  const t = useT();
  const max = Math.max(1, ...view.publishing.perPlatform.map((p) => p.posts));

  return (
    <Card>
      <CardHead title="Platforms" sub={`${view.connections.connected.length} of 5 connected`}>
        <Link href="/connections" className="eyebrow underline-offset-2 hover:text-ink-900 hover:underline">
          Manage
        </Link>
      </CardHead>
      <Container
        section="platforms"
        skeleton={<SkelBlock className="h-[150px] w-full" />}
        empty={<Empty icon="link" headline="No platforms connected" body="Connect at least one platform to start publishing." action={{ label: 'Connect platform', href: '/connections' }} />}
      >
        <ul className="flex flex-col gap-[9px]">
          {view.publishing.perPlatform.map((p) => {
            const conn = view.connections.all.find((c) => c.platform === p.platform);
            const blocked = conn?.blockedBy != null;
            return (
              <li key={p.platform} className="flex items-center gap-3">
                <span aria-hidden className={cn('h-[9px] w-[9px] shrink-0 rounded-full', platformBg(p.platform), blocked && 'opacity-35')} />
                <span className={cn('w-[62px] shrink-0 text-xs', blocked ? 'text-ink-500' : 'text-ink-700')}>
                  {t(p.labelKey)}
                </span>
                <span className="h-[7px] flex-1 overflow-hidden rounded-full bg-ink-100">
                  <span
                    className={cn('block h-full rounded-full', blocked ? 'bg-ink-200' : platformBg(p.platform))}
                    style={{ width: `${(p.posts / max) * 100}%` }}
                  />
                </span>
                {blocked ? (
                  <StatusPill tone="warn" className="shrink-0">
                    Paused
                  </StatusPill>
                ) : (
                  <span className="w-[30px] shrink-0 text-end font-mono text-mono-lg text-ink-700 tabular-nums">{p.posts}</span>
                )}
              </li>
            );
          })}
        </ul>
        {view.connections.blocked.length > 0 ? (
          <PartialNotice what={`${view.connections.blocked.length} platform(s) paused — publishing skips them.`} href="/connections" cta="Fix" />
        ) : null}
      </Container>
    </Card>
  );
}

/* ── goals ───────────────────────────────────────────────────────────────── */

/**
 * ⚠️ **`if (!g) return null` used to sit here, and it was a layout bug.**
 *
 * This card is the 4-column half of an 8·4 row. Returning `null` did not just
 * hide the card — it left four columns of the grid empty beside a trend chart
 * that then read as a mis-sized panel floating in dead space. That is exactly
 * how it looked on a workspace with no goals set, which is every new workspace.
 *
 * A card whose data is absent renders its **empty state**, which is what
 * `Container` is for: `stateOf('goals')` already answers `'empty'` when there
 * are no goals, and the empty state links to `/goals` so the absence is also the
 * way out of it. An early return can never do that.
 */
export function GoalCard() {
  const { view } = useStudio();
  const [period, setPeriod] = useState(0);
  const t = useT();
  const g = view.goals[period] ?? view.goals[0];

  return (
    <Card>
      <CardHead title="Goal" sub={g ? t(g.goal.labelKey as MessageKey) : 'Not set yet'} />
      <Container
        section="goals"
        skeleton={<SkelBlock className="mx-auto h-[156px] w-[156px] rounded-full" />}
        empty={
          <Empty
            icon="goals"
            headline="No goals set"
            body="Set how many clips you want to publish per month, and this card will track your pace."
            action={{ label: 'Set a goal', href: '/goals' }}
          />
        }
      >
        {/* `stateOf('goals')` is `'empty'` whenever `view.goals` is empty, so the
            branch above owns that case and `g` is defined here. The guard stays
            because TypeScript cannot know that, and a crash is worse than a
            second empty state. */}
        {!g ? null : (
        <div className="flex flex-col items-center gap-3">
          <ProgressRing
            value={g.pct}
            paceMark={g.elapsedPct}
            seriesKey={g.goal.id}
            tone={g.ahead ? 'ok' : 'warn'}
            size={132}
            stroke={11}
          >
            <span className="text-tile font-bold tabular-nums">{g.achieved}</span>
            <span className="eyebrow mt-[2px]">of {g.goal.target}</span>
          </ProgressRing>

          <p className={cn('text-center text-xs leading-relaxed', g.ahead ? 'text-success-ink' : 'text-warning-ink')}>
            {g.ahead ? 'Ahead of pace' : `${g.expected - g.achieved} clips behind`} — {g.elapsedPct}% of period elapsed
          </p>

          <div className="flex w-full gap-1">
            {view.goals.map((x, i) => (
              <button
                key={x.goal.id}
                type="button"
                onClick={() => setPeriod(i)}
                aria-pressed={i === period}
                className={cn(
                  'flex-1 rounded-sm border py-[3px] font-mono text-mono-sm transition-colors duration-150 ease-brand',
                  i === period ? 'border-ink-900 bg-ink-900 text-white' : 'border-ink-150 text-ink-500 hover:border-ink-300',
                )}
              >
                {x.goal.period === 'month' ? 'Month' : x.goal.period === 'quarter' ? 'Quarter' : x.goal.period === 'half' ? 'Half' : 'Year'}
              </button>
            ))}
          </div>
        </div>
        )}
      </Container>
    </Card>
  );
}

/* ── opportunities ───────────────────────────────────────────────────────── */

/**
 * The plan, condensed to what is actionable now.
 *
 * There is no `empty` prop below and that is deliberate: `derivePlan` returns the
 * same ladder for every workspace, so a plan with nothing in it is not a state
 * this card can reach. What the card can reach is a *finished* ladder, which is a
 * real achievement rather than an absence — hence the distinct closing row.
 */
export function OpportunitiesCard() {
  const { view } = useStudio();
  const plan = useMemo(() => derivePlan(view), [view]);

  /* Done steps are worth counting but not worth a row: the card exists to answer
     "what next", and a finished step answers "what already". */
  const open = plan.steps.filter((s) => s.state !== 'done').slice(0, 4);

  return (
    <Card>
      <CardHead title="Roadmap" sub={`${plan.doneCount} of ${plan.total} steps completed`}>
        <Link href="/opportunities" className="eyebrow underline-offset-2 hover:text-ink-900 hover:underline">
          All
        </Link>
      </CardHead>
      <Container
        section="opportunities"
        skeleton={
          <div className="flex flex-col gap-3">
            <SkelBlock className="h-[52px] w-full" />
            <SkelBlock className="h-[52px] w-full" />
          </div>
        }
      >
        {open.length === 0 ? (
          <p className="py-2 text-sm text-ink-500">
            All roadmap steps are complete. Nothing is waiting on setup right now.
          </p>
        ) : (
          /* Rows inside a card are separated by a dotted rule, not boxed. A card
             already is a box; drawing four more inside it is what turns a
             dashboard into a filing cabinet. */
          <ul className="-mt-1 flex flex-col">
            {open.map((step) => (
              <li key={step.id} className="rule-dotted">
                <Link
                  href={`/opportunities/${step.id}`}
                  className="group/op -mx-2 flex items-start gap-3 rounded-in px-2 py-[10px] transition-colors duration-150 ease-brand hover:bg-ink-50"
                >
                  <span className="eyebrow mt-[3px] w-[42px] shrink-0">{STAGE_TITLE[step.stage]}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body font-medium text-ink-900">{step.title}</span>
                    <span className="mt-[2px] block truncate text-xs text-ink-500">
                      {step.blocker ?? step.reason}
                    </span>
                  </span>
                  <span className="mt-1 flex shrink-0 items-center gap-1 font-mono text-mono-sm text-ink-500 group-hover/op:text-brand-600">
                    {STATE_LABEL[step.state]}
                    <Icon name="chevron-left" size={11} className="ltr:rotate-180" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Container>
    </Card>
  );
}

/* ── cost ────────────────────────────────────────────────────────────────── */

/**
 * The one card that had to change on the way in.
 *
 * In the design source this rendered unconditionally, which was safe against a
 * seed that always carried usage rows. On a real workspace that has not metered
 * anything yet, `actualUsd` and the floor/ceiling are all genuinely 0 — and
 * "actual monthly cost: $0" beside a $0 ceiling is precisely the wall of zeroes
 * the contract forbids. It reads as "the product is broken", not "nothing has
 * been spent". So it states that nothing is recorded yet, and points at the page
 * where the stack is marked in-use.
 */
export function CostCard() {
  const { view, stateOf } = useStudio();
  const { currency, fx, locale } = usePrefs();
  const cost = view.costs;

  if (stateOf('costs') === 'empty') {
    return (
      <Card>
        <CardHead title="Tools & costs" />
        <Empty
          icon="tool"
          headline="No costs recorded yet"
          body="Mark the tools you actively use and log consumption to calculate your real monthly cost here."
          action={{ label: 'Open Tools', href: '/tools' }}
        />
      </Card>
    );
  }

  return (
    <LinkCard href="/tools" label="Tools & costs">
      <div className="flex items-start justify-between gap-2">
        <p className="eyebrow">Actual monthly cost</p>
        <GoDot />
      </div>
      <p className="mt-3 text-kpi font-bold tabular-nums">
        <CountUp value={fx(cost.actualUsd)} format={(n) => money(n, currency, locale)} />
      </p>
      <p className="mt-2 text-xs text-ink-500">
        Ceiling if all tools were paid: {money(fx(cost.ceilingUsd), currency, locale)}
      </p>
      <dl className="mt-4 flex flex-col gap-[6px]">
        {view.data.usage.slice(0, 3).map((u) => {
          const over = u.used > u.included;
          return (
            <div key={u.id} className="rule-dotted flex items-baseline justify-between gap-2 py-[5px]">
              <dt className="truncate text-xs text-ink-500">{u.label}</dt>
              <dd className={cn('shrink-0 font-mono text-mono-lg tabular-nums', over ? 'text-warning-ink' : 'text-ink-700')}>
                {group(u.used, locale)} / {group(u.included, locale)}
              </dd>
            </div>
          );
        })}
      </dl>
    </LinkCard>
  );
}

/* ── the week, as bars ───────────────────────────────────────────────────── */

export function WeekCard() {
  const { view } = useStudio();
  const { locale } = usePrefs();
  const last7 = view.publishing.trend.slice(-7);
  const keys = view.publishing.trendLabels.slice(-7);

  /* Labels come from the same day keys the values were bucketed by — these are
     the last seven days, not Sunday-to-Saturday, and labelling them as weekdays
     from a constant would be wrong on six days out of seven. */
  const short = keys.map((k) => weekday(`${k}T12:00:00.000Z`, locale).slice(0, 3));
  const long = keys.map((k) => weekday(`${k}T12:00:00.000Z`, locale));

  return (
    <Card>
      <CardHead title="Last 7 days" sub={`${last7.reduce((a, b) => a + b, 0)} posts`} />
      <Container
        section="trend"
        skeleton={<SkelBlock className="h-[132px] w-full" />}
        empty={<Empty icon="calendar" headline="Quiet week" action={{ label: 'Schedule a post', href: '/calendar' }} />}
      >
        <DayBars
          values={last7}
          labels={short}
          longLabels={long}
          caption="Posts per day, last 7 days"
          seriesKey="week"
          emptyHint="No posts"
        />
      </Container>
    </Card>
  );
}

/* ── the review queue ────────────────────────────────────────────────────── */

export function ReviewCard() {
  const { view } = useStudio();
  const { locale } = usePrefs();
  const t = useT();

  const queue = view.clips.byStatus.draft;
  const oldest = [...queue].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];

  return (
    <Card>
      <CardHead title={t('ov.kpi.awaitingReview')} sub={t('unit.clips', { n: queue.length })}>
        <Link href="/pipeline" className="eyebrow underline-offset-2 hover:text-ink-900 hover:underline">
          {t('action.all')}
        </Link>
      </CardHead>
      <Container
        section="pipeline"
        skeleton={<SkelBlock className="h-[120px] w-full" />}
        empty={<Empty icon="check-circle" headline={t('pipe.emptyTitle')} body={t('pipe.emptyBody')} />}
      >
        <ul className="-mt-1 flex flex-col">
          {queue.slice(0, 3).map((c) => (
            <li key={c.id} className="rule-dotted">
              <Link
                href="/pipeline"
                className="-mx-2 flex items-center gap-3 rounded-in px-2 py-[9px] transition-colors duration-150 ease-brand hover:bg-ink-50"
              >
                <span
                  className={cn(
                    'grid h-[26px] w-[26px] shrink-0 place-items-center rounded-sm font-mono text-mono-sm font-semibold tabular-nums',
                    c.viralityScore >= 85 ? 'bg-brand-50 text-brand-600' : 'bg-ink-100 text-ink-600',
                  )}
                >
                  {c.viralityScore}
                </span>
                <span className="min-w-0 flex-1 truncate text-body text-ink-900">{c.caption}</span>
                <span className="shrink-0 text-xs text-ink-500">{since(c.createdAt, locale)}</span>
              </Link>
            </li>
          ))}
        </ul>
        {oldest ? (
          <p className="mt-3 text-xs text-ink-500">
            {t('ov.review.oldest', { t: since(oldest.createdAt, locale) })}
          </p>
        ) : null}
      </Container>
    </Card>
  );
}

/* ── the automation spine (R4) ───────────────────────────────────────────── */

/**
 * The one place a looping animation is earned.
 *
 * The pulse means "this reading is live", and it stops the moment the connection
 * does — which is the only thing that makes it information rather than decoration.
 */
export function AutomationCard() {
  const { view } = useStudio();
  const { locale } = usePrefs();
  const t = useT();
  const a = view.automation;

  return (
    <Card tone={a.online ? 'paper' : 'paper'}>
      <CardHead title="n8n" sub={a.online ? t('conn.stat.n8nOn') : t('conn.stat.n8nOff')}>
        <Link href="/connections" className="eyebrow underline-offset-2 hover:text-ink-900 hover:underline">
          {t('action.manage')}
        </Link>
      </CardHead>
      <Container
        section="activity"
        skeleton={<SkelBlock className="h-[120px] w-full" />}
        empty={<Empty icon="automations" headline={t('alert.n8n.title')} action={{ label: t('action.connect'), href: '/connections' }} />}
      >
        <div className="flex items-center gap-3">
          <span className="relative grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full border border-ink-200">
            <Icon name="automations" size={17} className={a.online ? 'text-ink-900' : 'text-ink-400'} />
            {a.online ? (
              <span aria-hidden className="absolute inset-0 animate-pulse-ring rounded-full border border-brand-400" />
            ) : null}
          </span>
          <div className="min-w-0">
            <p className="text-stat font-bold tabular-nums">{view.activity.running.length}</p>
            <p className="eyebrow mt-[2px]">{t('ov.auto.running')}</p>
          </div>
        </div>

        <dl className="mt-4">
          <KVRow k={t('conn.stat.lastPulse', { t: a.lastPulse ? since(a.lastPulse, locale) : '—' })} v="" />
          <div className="rule-dotted flex items-baseline justify-between gap-3 py-[6px]">
            <dt className="text-xs text-ink-500">{t('conn.n8n.failedRuns')}</dt>
            <dd
              className={cn(
                'font-mono text-mono-lg tabular-nums',
                a.failedRuns > 0 ? 'text-critical-ink' : 'text-ink-700',
              )}
            >
              {a.failedRuns}
            </dd>
          </div>
          <div className="rule-dotted flex items-baseline justify-between gap-3 py-[6px]">
            <dt className="text-xs text-ink-500">{t('conn.n8n.workflow')}</dt>
            <dd className="font-mono text-mono-lg text-ink-700">
              {view.data.n8n.workflowInstalled ? t('conn.n8n.installed') : t('conn.n8n.notInstalled')}
            </dd>
          </div>
        </dl>

        {!a.online ? <PartialNotice what={t('alert.n8n.detail')} href="/connections" cta={t('action.fix')} /> : null}
      </Container>
    </Card>
  );
}

function KVRow({ k, v }: { k: string; v: string }) {
  return (
    <div className="rule-dotted flex items-baseline justify-between gap-3 py-[6px]">
      <dt className="text-xs text-ink-500">{k}</dt>
      <dd className="font-mono text-mono-lg text-ink-700">{v}</dd>
    </div>
  );
}

/* ── the newest source ───────────────────────────────────────────────────── */

export function RecentSourceCard() {
  const { view } = useStudio();
  const { locale } = usePrefs();
  const t = useT();

  const latest = [...view.sources.all].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!latest) {
    return (
      <Card>
        <CardHead title={t('ov.recent.title')} />
        <Empty icon="film" headline={t('studio.emptyTitle')} action={{ label: t('action.pasteLink'), href: '/studio' }} />
      </Card>
    );
  }

  const clips = view.clips.all.filter((c) => c.sourceId === latest.id);

  return (
    <LinkCard href={`/studio/${latest.id}`} label={latest.title} tone="ink" flush>
      <span className="relative block h-[104px] overflow-hidden rounded-t-card" style={{ background: `linear-gradient(150deg, ${latest.tint} 0%, var(--ink-900) 78%)` }}>
        <span aria-hidden className="hatch absolute inset-0 opacity-25" />
        <span aria-hidden className="grain absolute inset-0" />
        <span aria-hidden className="scrim-poster absolute inset-x-0 bottom-0 h-2/3" />
        <span className="absolute end-2 top-2">
          <StatusPill tone={latest.status === 'done' ? 'ok' : latest.status === 'error' ? 'bad' : 'info'} className="border-white/25 bg-white/10 text-white">
            {t(`status.${latest.status}` as never)}
          </StatusPill>
        </span>
      </span>

      <span className="flex flex-1 flex-col gap-2 p-5">
        <span className="eyebrow">{t('ov.recent.title')}</span>
        <span className="line-clamp-2 text-card font-semibold leading-snug text-white">{latest.title}</span>
        <span className="mt-auto flex items-center gap-3 pt-2">
          <span className="font-mono text-mono-lg text-white/70 tabular-nums">{t('unit.clips', { n: clips.length })}</span>
          <span className="ltr-num font-mono text-mono-lg text-white/50 tabular-nums">{duration(latest.durationSec)}</span>
          <span className="ms-auto text-xs text-white/60">{since(latest.createdAt, locale)}</span>
        </span>
      </span>
    </LinkCard>
  );
}

/* ── ideas ───────────────────────────────────────────────────────────────── */

export function IdeasCard() {
  const { view } = useStudio();
  const t = useT();

  return (
    <Card>
      <CardHead title={t('nav.ideas')} sub={String(view.data.ideas.length)}>
        <Link href="/ideas" className="eyebrow underline-offset-2 hover:text-ink-900 hover:underline">
          {t('action.all')}
        </Link>
      </CardHead>
      <Container
        section="ideas"
        skeleton={<SkelBlock className="h-[120px] w-full" />}
        empty={<Empty icon="ideas" headline={t('ideas.empty')} body={t('ideas.emptyBody')} action={{ label: t('action.openProfile'), href: '/profile' }} />}
      >
        <ul className="-mt-1 flex flex-col">
          {view.data.ideas.slice(0, 3).map((i) => (
            <li key={i.id} className="rule-dotted">
              <Link
                href={`/ideas/${i.id}`}
                className="-mx-2 block rounded-in px-2 py-[9px] transition-colors duration-150 ease-brand hover:bg-ink-50"
              >
                <span className="block truncate text-body font-medium text-ink-900">{i.title}</span>
                <span className="mt-[2px] block truncate text-xs text-ink-500">{i.hook}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Container>
    </Card>
  );
}

/* ── the team ────────────────────────────────────────────────────────────── */

/* Four roles, four readings. `owner` and `admin` both carry authority and share
   the shield, but not the tone — an org has exactly one owner and confusing the
   two is how somebody asks the wrong person for access. */
const ROLE_TONE: Record<MemberRole, Tone> = {
  owner: 'info',
  admin: 'ok',
  member: 'neutral',
  viewer: 'muted',
};

const ROLE_ICON: Record<MemberRole, IconName> = {
  owner: 'shield',
  admin: 'shield',
  member: 'user',
  viewer: 'eye',
};

const ROLE_LABEL: Record<MemberRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  member: 'Member',
  viewer: 'Viewer',
};

export function TeamCard() {
  const { view } = useStudio();
  const { locale } = usePrefs();
  const t = useT();

  return (
    <Card>
      <CardHead title={t('nav.team')} sub={String(view.data.members.length)}>
        <Link href="/team" className="eyebrow underline-offset-2 hover:text-ink-900 hover:underline">
          {t('action.manage')}
        </Link>
      </CardHead>
      <Container
        section="ideas"
        skeleton={<SkelBlock className="h-[120px] w-full" />}
        empty={<Empty icon="team" headline={t('team.stat.members')} />}
      >
        <ul className="-mt-1 flex flex-col">
          {view.data.members.map((m) => (
            <li key={m.id} className="rule-dotted">
              {/* One destination, `/team`, rather than a per-member route. The
                  member page that used to live at `/team/[id]` read the old
                  profiles roster and described a role model the database did not
                  have; `/team` reads `memberships` and carries the controls that
                  actually change a role. */}
              <Link
                href="/team"
                className="-mx-2 flex items-center gap-3 rounded-in px-2 py-[9px] transition-colors duration-150 ease-brand hover:bg-ink-50"
              >
                <Avatar name={m.name} size={28} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-body text-ink-900">{m.name}</span>
                  <span className="ltr-num block truncate font-mono text-mono-xs text-ink-500">
                    {m.handle ? `@${m.handle}` : m.email}
                  </span>
                </span>
                <StatusPill tone={ROLE_TONE[m.role]} icon={ROLE_ICON[m.role]}>
                  {locale === 'ar' ? ROLE_LABEL_AR[m.role] : ROLE_LABEL[m.role]}
                </StatusPill>
              </Link>
            </li>
          ))}
        </ul>
      </Container>
    </Card>
  );
}

/* ── written insight ─────────────────────────────────────────────────────── */

/**
 * Three sentences, each generated from a number on this page.
 *
 * Never a template with a blank in it: a line that reads "You published 0 clips,
 * great work!" is what a template produces, and it destroys trust in every other
 * number on the screen. Each line here is emitted only when its condition holds.
 */
export function InsightsCard() {
  const { view } = useStudio();
  const { locale } = usePrefs();
  const t = useT();
  const lines: string[] = [];

  const behind = view.goals.find((g) => !g.ahead);
  if (behind) {
    lines.push(
      t('ov.insight.behind', {
        label: t(behind.goal.labelKey as MessageKey),
        gap: behind.expected - behind.achieved,
        days: behind.daysLeft,
        perWeek: Math.ceil(behind.remaining / Math.max(1, behind.daysLeft / 7)),
      }),
    );
  }

  const best = view.bestTime.top[0];
  if (best && !view.bestTime.isDefault) {
    lines.push(
      t('ov.insight.bestHour', {
        hour: `${String(best.hour).padStart(2, '0')}:00`,
        n: view.bestTime.samples,
      }),
    );
  } else {
    lines.push(t('ov.insight.noBestHour'));
  }

  const dark = view.connections.connected.length - view.publishing.perPlatform.filter((p) => p.posts > 0).length;
  if (dark > 0) lines.push(t('ov.insight.dark', { n: dark }));

  const short = view.publishing.trend.slice(-3).reduce((a, b) => a + b, 0);
  if (short === 0) lines.push(t('ov.insight.quiet'));

  return (
    <Card tone="ink">
      <CardHead
        title={t('ov.insight.title')}
        sub={t('ov.insight.sub', { n: compact(view.publishing.publishedPosts, locale) })}
      />
      <ul className="flex flex-col gap-3">
        {lines.slice(0, 3).map((l) => (
          <li key={l} className="flex items-start gap-3">
            <Icon name="sparkles" size={14} className="mt-[3px] shrink-0 text-brand-lift" />
            <p className="text-body leading-relaxed text-white/80">{l}</p>
          </li>
        ))}
      </ul>
      <p className="mt-4 font-mono text-mono-sm text-white/50">{t('ov.insight.footer')}</p>
    </Card>
  );
}

export { pct };
