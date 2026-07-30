'use client';

import { useT } from '@/lib/prefs';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import {
  AutomationCard,
  CostCard,
  GoalCard,
  IdeasCard,
  InsightsCard,
  KpiRow,
  OpportunitiesCard,
  PlatformsCard,
  RecentSourceCard,
  ReviewCard,
  StatusCard,
  TeamCard,
  TrendCard,
  WeekCard,
} from '@/components/overview/Cards';
import { AssistantButton } from '@/components/overview/AssistantButton';
import { Hero } from '@/components/overview/Hero';
import { PageHeader } from '@/components/shell/PageHeader';

/**
 * The overview — thirteen containers on twelve columns.
 *
 * Reading order is the layout: what happened → how it is trending → where it
 * went → what is waiting on you → what it costs → who and what is next.
 *
 * **Each row is its own `RevealGroup`, not one group around the page.** A single
 * group spanning the whole body is one IntersectionObserver deciding whether
 * *everything* is visible: if its threshold is never satisfied — a tall body, a
 * short viewport — every child stays at `opacity: 0` and the page renders blank
 * below the fold with no error anywhere. Per-row groups also give the stagger
 * the meaning it is supposed to have: rows arrive as you reach them.
 */
export default function OverviewPage() {
  const t = useT();

  return (
    <>
      {/*
        The header's action slot holds an ACTION again.

        It briefly held the subscription tier, which was the wrong shape for the
        slot: a header's action position is where buttons live, so anything
        placed there reads as pressable — and a plan is state, not an action.
        The plan moved to the account plate at the top of the rail, beside the
        identity it describes. The production actions were never lost either:
        "process the latest video" and "paste a link" are in the hero directly
        below, and again on /pipeline and /studio.
      */}
      <PageHeader title={t('ov.title')} lede={t('ov.lede')} actions={<AssistantButton />} />

      <Hero />

      {/* 3 · 3 · 3 · 3 — KpiRow owns its own grid, so it reveals as one block.
          `display: contents` on a motion element would drop the transform. */}
      <RevealBlock>
        <KpiRow />
      </RevealBlock>

      {/* 8 · 4 */}
      <RevealGroup className="grid gap-4 lg:grid-cols-12">
        <RevealItem className="lg:col-span-8">
          <TrendCard />
        </RevealItem>
        <RevealItem className="lg:col-span-4">
          <GoalCard />
        </RevealItem>
      </RevealGroup>

      {/* 4 · 4 · 4 — where it went */}
      <RevealGroup className="grid gap-4 lg:grid-cols-12">
        <RevealItem className="lg:col-span-4">
          <PlatformsCard />
        </RevealItem>
        <RevealItem className="lg:col-span-4">
          <WeekCard />
        </RevealItem>
        <RevealItem className="lg:col-span-4">
          <StatusCard />
        </RevealItem>
      </RevealGroup>

      {/* 4 · 4 · 4 — the working set */}
      <RevealGroup className="grid gap-4 lg:grid-cols-12">
        <RevealItem className="lg:col-span-4">
          <ReviewCard />
        </RevealItem>
        <RevealItem className="lg:col-span-4">
          <RecentSourceCard />
        </RevealItem>
        <RevealItem className="lg:col-span-4">
          <AutomationCard />
        </RevealItem>
      </RevealGroup>

      {/* 8 · 4 */}
      <RevealGroup className="grid gap-4 lg:grid-cols-12">
        <RevealItem className="lg:col-span-8">
          <OpportunitiesCard />
        </RevealItem>
        <RevealItem className="lg:col-span-4">
          <CostCard />
        </RevealItem>
      </RevealGroup>

      {/* 4 · 4 · 4 — what is next */}
      <RevealGroup className="grid gap-4 lg:grid-cols-12">
        <RevealItem className="lg:col-span-4">
          <IdeasCard />
        </RevealItem>
        <RevealItem className="lg:col-span-4">
          <TeamCard />
        </RevealItem>
        <RevealItem className="lg:col-span-4">
          <InsightsCard />
        </RevealItem>
      </RevealGroup>
    </>
  );
}
