'use client';

import type { ReactElement, ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { fullDate } from '@/lib/format';
import { MESSAGES, type MessageKey } from '@/lib/messages';
import { usePrefs, useT } from '@/lib/prefs';
import type { GoalView } from '@/lib/studio/derive';
import { useStudio } from '@/lib/studio/provider';
import type { Goal } from '@/lib/types';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';
import { Empty, Loading, SkelBlock, SkelLine } from '@/components/ui/States';
import { ProgressRing } from '@/components/ui/charts/ProgressRing';

/**
 * Goals.
 *
 * The number that matters is not `achieved / target` — it is **achieved against
 * what the pace implies by now**. A quarter target at 30% looks alarming in week
 * two and complacent in week eleven, and only the pace line tells them apart.
 * So the ring carries a pace mark, and the sentence under it compares to pace,
 * never to the total.
 *
 * `achieved` is counted from published clips on every render. It is never
 * stored, which is why this page and the overview KPI cannot disagree.
 *
 * On a live workspace the `goals` table is usually absent (it arrives with
 * migration 0010), so `view.goals` is `[]` and the empty branch is the branch
 * that actually renders. It is therefore written as a first-class screen, not as
 * a placeholder — and because nothing in the product can *create* a goal yet, it
 * offers no control that pretends otherwise.
 */
export default function GoalsPage(): ReactElement {
  const { view, stateOf } = useStudio();
  const t = useT();
  const state = stateOf('goals');

  const behind = view.goals.filter((g) => !g.ahead);
  const ahead = view.goals.length - behind.length;

  return (
    <>
      <PageHeader title={t('goals.title')} lede={t('goals.lede')} />

      {state === 'loading' ? (
        <RevealBlock>
          <GoalsSkeleton />
        </RevealBlock>
      ) : state === 'empty' ? (
        <NoGoals />
      ) : (
        <>
          <RevealBlock>
            <Card>
              <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                <Stat
                  k={t('goals.stat.published')}
                  v={view.publishing.publishedClips}
                  d={t('goals.stat.publishedSub')}
                />
                {/* Green only when there is something to be green about — a bold
                    "0" in the success colour is the kind of detail that teaches
                    the reader to stop trusting the colours. */}
                <Stat
                  k={t('goals.stat.ahead')}
                  v={ahead}
                  d={`of ${view.goals.length}`}
                  tone={ahead > 0 ? 'ok' : undefined}
                />
                <Stat
                  k={t('goals.stat.behind')}
                  v={behind.length}
                  d={behind.length > 0 ? t('goals.stat.behindSub') : 'None'}
                  tone={behind.length > 0 ? 'warn' : undefined}
                />
                <Stat
                  k={t('goals.stat.month')}
                  v={view.publishing.monthToDate}
                  d={t('goals.stat.monthSub', { n: view.publishing.previousMonthToDate })}
                />
              </dl>
            </Card>
          </RevealBlock>

          <RevealGroup className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {view.goals.map((g) => (
              <RevealItem key={g.goal.id}>
                <GoalTile g={g} />
              </RevealItem>
            ))}
          </RevealGroup>
        </>
      )}

      <RevealBlock>
        <PaceExplainer />
      </RevealBlock>
    </>
  );
}

/* ── one goal ────────────────────────────────────────────────────────────── */

/**
 * `label_key` is free text in Postgres, so it may not name a message, and the
 * translator's ⟨missing string⟩ marker — right in review — is wrong as the
 * heading of every card on the page. The period is an enum, so it always
 * resolves.
 */
const PERIOD_KEY = {
  month: 'ov.goal.period.month',
  quarter: 'ov.goal.period.quarter',
  half: 'ov.goal.period.half',
  year: 'ov.goal.period.year',
} as const satisfies Record<Goal['period'], MessageKey>;

function GoalTile({ g }: { g: GoalView }): ReactElement {
  const { locale } = usePrefs();
  const t = useT();

  const label =
    g.goal.labelKey in MESSAGES.ar ? t(g.goal.labelKey as MessageKey) : t(PERIOD_KEY[g.goal.period]);
  /* remaining ÷ weeks left. Below one week the rate is the remainder itself, and
     dividing by a fraction would inflate it into a number nobody can act on. */
  const perWeek = g.daysLeft > 0 ? Math.ceil(g.remaining / Math.max(1, g.daysLeft / 7)) : null;

  return (
    /* The reference tinted the whole border for a goal behind pace. An inset ring
       carries the same signal without fighting the card's own border class, which
       `cn` cannot resolve — it joins, it does not merge. */
    <Card className={cn('h-full items-center gap-4', !g.ahead && 'ring-1 ring-inset ring-warning-line')}>
      <div className="flex w-full items-center justify-between gap-2">
        <h2 className="truncate text-card font-semibold">{label}</h2>
        <StatusPill tone={g.ahead ? 'ok' : 'warn'}>{g.ahead ? t('goals.ahead') : t('goals.behind')}</StatusPill>
      </div>

      <ProgressRing
        value={g.pct}
        paceMark={g.elapsedPct}
        seriesKey={g.goal.id}
        tone={g.ahead ? 'ok' : 'warn'}
        size={140}
        stroke={12}
      >
        <span className="text-tile font-bold tabular-nums">{g.achieved}</span>
        <span className="eyebrow mt-[2px]">of {g.goal.target}</span>
      </ProgressRing>

      <p className={cn('text-center text-xs leading-relaxed', g.ahead ? 'text-success-ink' : 'text-warning-ink')}>
        {g.ahead
          ? t('goals.aheadBy', { n: g.achieved - g.expected })
          : t('goals.behindBy', { n: g.expected - g.achieved })}
      </p>

      <dl className="w-full">
        <KV k={t('goals.paceSays')} v={t('unit.clips', { n: g.expected })} />
        <KV k={t('goals.elapsed')} v={<span className="ltr-num">{g.elapsedPct}%</span>} />
        <KV k={t('goals.left')} v={`${g.daysLeft} days`} />
        <KV k={t('goals.perWeek')} v={perWeek === null ? '—' : String(perWeek)} />
      </dl>

      <p className="w-full text-center font-mono text-mono-sm text-ink-500">
        {fullDate(g.goal.startsAt, locale)} — {fullDate(g.goal.endsAt, locale)}
      </p>
    </Card>
  );
}

/* ── the empty workspace ─────────────────────────────────────────────────── */

/**
 * Two genuinely different absences, and flattening them would send the reader
 * hunting for a button that was never built: the table is not migrated yet, or
 * the table is there and nobody has written a row. `degraded` already knows
 * which, because the loader records every read that fell back to empty.
 *
 * No "add a goal" control in either case — there is no action behind it.
 */
function NoGoals(): ReactElement {
  const { view, degraded } = useStudio();
  const t = useT();

  const tableMissing = degraded.includes('goals');
  const published = view.publishing.publishedClips;

  return (
    <>
      <RevealBlock>
        <Card>
          <CardHead title={t('nav.goals')} />
          <Empty
            icon="goals"
            headline={t('ov.goal.empty')}
            body={
              tableMissing
                ? 'The goals table has not been created in the database yet — migration 0010 adds it. Once applied, every goal will be tracked against its pace here.'
                : 'The goals table exists but has no rows yet. Goals are currently configured directly in the database.'
            }
            /* The only honest action on this page: if nothing has been published
               there is no count for a goal to measure, and production is where
               that starts. Otherwise no control at all. */
            action={published === 0 ? { label: 'Start Production', href: '/studio' } : undefined}
          />
        </Card>
      </RevealBlock>

      {/* Real numbers only, and only once there are any — a card of zeroes reads
          as a broken product rather than as an empty one. */}
      {published > 0 ? (
        <RevealBlock>
          <Card>
            <CardHead title="Baseline Metric for All Goals" />
            <dl className="grid grid-cols-2 gap-4">
              <Stat k={t('goals.stat.published')} v={published} d={t('goals.stat.publishedSub')} />
              <Stat
                k={t('goals.stat.month')}
                v={view.publishing.monthToDate}
                d={t('goals.stat.monthSub', { n: view.publishing.previousMonthToDate })}
              />
            </dl>
          </Card>
        </RevealBlock>
      ) : null}
    </>
  );
}

/* ── the explainer ───────────────────────────────────────────────────────── */

/** Renders in every state: it explains the ring, which is the page's whole idea. */
function PaceExplainer(): ReactElement {
  const t = useT();

  return (
    <Card>
      <CardHead title={t('goals.markTitle')} />
      <p className="max-w-prose text-body leading-relaxed text-ink-600">{t('goals.markBody')}</p>
      <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-ink-500">
        <Icon name="info" size={13} className="mt-[2px] shrink-0" />
        <span>{t('goals.countNote')}</span>
      </p>
      <p className="mt-2 flex items-start gap-2 text-xs leading-relaxed text-ink-500">
        <Icon name="info" size={13} className="mt-[2px] shrink-0" />
        <span>
          This page reads and evaluates the <span className="ltr">goals</span> table — goal creation and editing are
          currently managed in the database.
        </span>
      </p>
    </Card>
  );
}

/* ── local pieces ────────────────────────────────────────────────────────── */

/**
 * The reference reached for a shared `Bits` module that this repo never landed.
 * Both pieces are two-line presentational atoms used by one page, so they live
 * next to it rather than becoming a fifth vocabulary file.
 */
function Stat({
  k,
  v,
  d,
  tone,
}: {
  k: string;
  v: ReactNode;
  d?: ReactNode;
  tone?: 'ok' | 'warn' | 'bad';
}): ReactElement {
  return (
    <div className="min-w-0">
      <dt className="eyebrow">{k}</dt>
      <dd>
        <p
          className={cn(
            'mt-2 truncate text-stat font-bold tabular-nums',
            tone === 'ok'
              ? 'text-success-ink'
              : tone === 'warn'
                ? 'text-warning-ink'
                : tone === 'bad'
                  ? 'text-critical-ink'
                  : 'text-ink-900',
          )}
        >
          {v}
        </p>
        {d ? <p className="mt-1 truncate text-xs text-ink-500">{d}</p> : null}
      </dd>
    </div>
  );
}

function KV({ k, v }: { k: string; v: ReactNode }): ReactElement {
  return (
    <div className="rule-dotted flex items-baseline justify-between gap-4 py-[7px]">
      <dt className="shrink-0 text-xs text-ink-500">{k}</dt>
      <dd className="min-w-0 truncate font-mono text-xs font-medium tabular-nums text-ink-900">{v}</dd>
    </div>
  );
}

/** the geometry of four goal tiles, so the retry does not collapse the page */
function GoalsSkeleton(): ReactElement {
  const t = useT();

  return (
    <Loading label={t('goals.title')}>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Card key={i} className="items-center gap-4">
            <SkelLine w="60%" h={8} className="self-start" />
            <SkelBlock className="h-[140px] w-[140px] rounded-full" />
            <SkelLine w="80%" h={7} />
            <SkelLine w="100%" h={7} />
          </Card>
        ))}
      </div>
    </Loading>
  );
}
