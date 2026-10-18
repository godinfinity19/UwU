'use client';

import Link from 'next/link';
import { useMemo } from 'react';

import { useT } from '@/lib/prefs';
import {
  derivePlan,
  STAGE_ICON,
  STAGE_TITLE,
  STATE_ICON,
  STATE_LABEL,
  STATE_TONE,
  type PlanStep,
} from '@/lib/studio/opportunities';
import { useStudio } from '@/lib/studio/provider';
import { RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { ButtonLink } from '@/components/ui/Button';
import { Card, CardHead, LinkCard } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StatusPill, Tag } from '@/components/ui/Pill';
import { ErrorState, Loading, PartialNotice, SkelBlock } from '@/components/ui/States';

/**
 * The plan for THIS workspace.
 *
 * What was here before was a rules engine: eight conditions read the workspace's
 * own production pipeline and each one either fired or stayed quiet. It had one
 * fatal property — every condition required data that only exists after weeks of
 * use, so a workspace on its first day matched none of them and this page told the
 * customer with the most to do that everything was fine.
 *
 * A ladder cannot fail that way. Every step exists for every workspace; what
 * changes is its state. And because the steps read the profile the customer filled
 * in, the reasons are observations about them — their stated cadence against their
 * real one — rather than a count of rows they never asked about.
 *
 * There is no empty state below, and that is not an omission: `derivePlan` returns
 * the same thirteen steps for every workspace, so an empty ladder is not a state
 * this page can reach.
 *
 * Every control is navigation to the screen where the step is actually done. There
 * is nothing here that reports success without doing anything, because there is
 * nothing here that acts.
 */
export default function OpportunitiesPage() {
  const { view, stateOf, retry, degraded } = useStudio();
  const t = useT();
  const plan = useMemo(() => derivePlan(view), [view]);

  /* `stateOf('opportunities')` still answers for the retired rules engine, so its
     `empty` is deliberately not honoured here — see the note in the header. Only
     the loading and error answers are about the request itself. */
  const state = stateOf('opportunities');

  if (state === 'loading') {
    return (
      <>
        <PageHeader title={t('opps.title')} lede="Reading workspace data to build your action plan." />
        <Loading label={t('opps.title')}>
          <SkelBlock className="h-[92px] w-full" />
          <SkelBlock className="h-[76px] w-full" />
          <SkelBlock className="h-[76px] w-full" />
          <SkelBlock className="h-[76px] w-full" />
        </Loading>
      </>
    );
  }

  if (state === 'error') {
    return (
      <>
        <PageHeader title={t('opps.title')} />
        <ErrorState
          headline={t('opps.title')}
          cause="Could not read workspace data. Your growth plan derives directly from live workspace state."
          onRetry={retry}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={t('opps.title')}
        lede={plan.headline}
        actions={
          <span className="flex items-center gap-2">
            <span className="font-mono text-mono-lg tabular-nums text-ink-700">
              {plan.doneCount}/{plan.total}
            </span>
            <span className="eyebrow">Completed</span>
          </span>
        }
      />

      {degraded.length > 0 ? (
        <PartialNotice
          what={`Some tables could not be read (${degraded.join(', ')}), so steps depending on them may appear incomplete.`}
          href="/help"
          cta="Details"
        />
      ) : null}

      {plan.next ? (
        <Card tone="ink">
          <CardHead title="Next Step" sub={STAGE_TITLE[plan.next.stage]} />
          <p className="text-lead font-semibold">{plan.next.title}</p>
          <p className="mt-2 max-w-prose text-body leading-relaxed text-white/75">{plan.next.reason}</p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <ButtonLink href={plan.next.href} variant="onInkSolid" iconAfter="arrow-right">
              {plan.next.cta}
            </ButtonLink>
            <ButtonLink href={`/opportunities/${plan.next.id}`} variant="onInk">
              Why this step
            </ButtonLink>
          </div>
        </Card>
      ) : (
        <Card>
          <CardHead title="No actionable step open right now" />
          <p className="max-w-prose text-body leading-relaxed text-ink-600">
            Every immediately actionable step is complete. Remaining steps are waiting on upstream conditions explained
            below each item.
          </p>
        </Card>
      )}

      <RevealGroup className="flex flex-col gap-2">
        {plan.steps.map((step, i) => (
          <RevealItem key={step.id} className="flex">
            <StepRow step={step} index={i + 1} />
          </RevealItem>
        ))}
      </RevealGroup>

      <Card>
        <CardHead title="Tailored to Your Content Profile" sub="4 inputs">
          <Link
            href="/profile"
            className="eyebrow underline-offset-2 hover:text-ink-900 hover:underline"
          >
            Edit
          </Link>
        </CardHead>
        <dl>
          {plan.basis.map((fact) => (
            <div key={fact.label} className="rule-dotted flex items-baseline justify-between gap-3 py-[7px]">
              <dt className="text-xs text-ink-500">{fact.label}</dt>
              <dd
                className={
                  fact.filled ? 'min-w-0 text-end text-body text-ink-900' : 'min-w-0 text-end text-body text-ink-500'
                }
              >
                {fact.value}
              </dd>
            </div>
          ))}
        </dl>
        {plan.personalised ? null : (
          <p className="mt-3 flex max-w-prose items-start gap-2 text-xs leading-relaxed text-ink-500">
            <Icon name="info" size={13} className="mt-[2px] shrink-0" />
            The steps above use default baselines until your Content Profile is completed; once filled, recommendations
            adapt to your cadence and audience.
          </p>
        )}
      </Card>

      <Card>
        <CardHead title="How This Plan Works" />
        <p className="max-w-prose text-body leading-relaxed text-ink-600">
          The ladder is fixed while each step’s status derives live from your workspace data: completed, ready to
          execute now, or blocked by an upstream prerequisite. Steps are prioritized by how many downstream actions they
          unlock — and because status is derived automatically, completed steps check themselves off as soon as their
          condition is met.
        </p>
      </Card>
    </>
  );
}

/** one rung — the whole row is the link, so there is no second target to miss */
function StepRow({ step, index }: { step: PlanStep; index: number }) {
  const muted = step.state === 'done';

  return (
    <LinkCard
      href={`/opportunities/${step.id}`}
      label={step.title}
      className="gap-3 sm:flex-row sm:items-center"
    >
      <span className="flex min-w-0 flex-1 items-start gap-3">
        <span className="mt-[2px] grid h-[26px] w-[26px] shrink-0 place-items-center rounded-in border border-ink-150 bg-ink-50 font-mono text-mono-sm tabular-nums text-ink-500">
          {index}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className={muted ? 'text-card font-semibold text-ink-500' : 'text-card font-semibold'}>
              {step.title}
            </span>
            <Tag>
              <Icon name={STAGE_ICON[step.stage]} size={10} className="me-1" />
              {STAGE_TITLE[step.stage]}
            </Tag>
          </span>
          <span className="mt-1 block text-body leading-relaxed text-ink-600">{step.reason}</span>
          {step.blocker ? (
            <span className="mt-2 flex items-start gap-2 text-xs leading-relaxed text-warning-ink">
              <Icon name="lock" size={12} className="mt-[2px] shrink-0" />
              {step.blocker}
            </span>
          ) : null}
        </span>
      </span>

      <span className="flex shrink-0 items-center gap-3">
        {/* the word already names the state, and the tone's default glyph would
            say something else entirely */}
        <StatusPill tone={STATE_TONE[step.state]} icon={STATE_ICON[step.state]}>
          {STATE_LABEL[step.state]}
        </StatusPill>
        {step.state === 'ready' ? (
          <span className="flex items-center gap-1 text-body font-medium group-hover/card:text-brand-600">
            {step.cta}
            <Icon name="chevron-left" size={12} className="ltr:rotate-180" />
          </span>
        ) : (
          <span className="font-mono text-mono-sm tabular-nums text-ink-500">
            {step.unblocks > 0 ? `Unlocks ${step.unblocks}` : '—'}
          </span>
        )}
      </span>
    </LinkCard>
  );
}
