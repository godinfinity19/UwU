'use client';

import Link from 'next/link';
import { notFound, useParams } from 'next/navigation';
import { useMemo, type ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { useT } from '@/lib/prefs';
import {
  derivePlan,
  STAGE_ICON,
  STAGE_LEDE,
  STAGE_TITLE,
  STATE_ICON,
  STATE_LABEL,
  STATE_TONE,
  type PlanStep,
} from '@/lib/studio/opportunities';
import { useStudio } from '@/lib/studio/provider';
import { PageHeader } from '@/components/shell/PageHeader';
import { ButtonLink } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StatusPill, Tag } from '@/components/ui/Pill';
import { ErrorState, Loading, PartialNotice, SkelBlock } from '@/components/ui/States';

/**
 * One step of the plan, read out of the same `derivePlan` result the list renders.
 *
 * Under the rules engine this id addressed a rule *result*, so a resolved card
 * genuinely stopped existing and this page 404'd on it — a link that worked
 * yesterday died the moment the problem it named went away. A plan step is the
 * opposite kind of thing: it exists for every workspace at all times, done or
 * not, so the only way to reach `notFound` now is a URL that never named a step.
 * A finished step stays readable, marked "Completed" — which is what makes the page
 * shareable at all.
 */
export default function PlanStepPage() {
  const params = useParams<{ id: string }>();
  const { view, stateOf, retry, degraded } = useStudio();
  const t = useT();
  const plan = useMemo(() => derivePlan(view), [view]);

  /* same reading as the list: only the request's own loading/error answers are
     honoured — `empty` still describes the retired engine's output */
  const state = stateOf('opportunities');

  if (state === 'loading') {
    return (
      <>
        <PageHeader title={t('opps.title')} lede="Reading workspace data to evaluate this step." />
        <Loading label={t('opps.title')}>
          <SkelBlock className="h-[76px] w-full" />
          <SkelBlock className="h-[160px] w-full" />
          <SkelBlock className="h-[120px] w-full" />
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
          cause="Could not read workspace data, so this step’s current status cannot be determined."
          onRetry={retry}
        />
      </>
    );
  }

  const step = plan.steps.find((s) => s.id === params.id);
  if (!step) notFound();

  const dependsOn = step.needs
    .map((id) => plan.steps.find((s) => s.id === id))
    .filter((s): s is PlanStep => s !== undefined);
  const unlocks = plan.steps.filter((s) => s.needs.includes(step.id));

  return (
    <>
      <PageHeader
        title={step.title}
        back={{ href: '/opportunities', label: t('opps.title') }}
        actions={
          <>
            <StatusPill tone={STATE_TONE[step.state]} icon={STATE_ICON[step.state]}>
              {STATE_LABEL[step.state]}
            </StatusPill>
            {/* Navigation, never an act: the step is *done* on its own screen, and
                the label only stays imperative while doing it is what comes next. */}
            <ButtonLink
              href={step.href}
              variant={step.state === 'ready' ? 'solid' : 'outline'}
              iconAfter="arrow-right"
            >
              {step.state === 'ready' ? step.cta : 'Open Screen'}
            </ButtonLink>
          </>
        }
      />

      {degraded.length > 0 ? (
        <PartialNotice
          what={`Some tables could not be read (${degraded.join(', ')}), so this step’s status may appear incomplete.`}
          href="/help"
          cta="Details"
        />
      ) : null}

      <Callout icon="info" tone="info" title="Why This Step Matters">
        {step.reason}
      </Callout>

      {step.blocker ? (
        <Callout icon="lock" tone="warn" title="What Is Blocking This Step">
          {step.blocker}
        </Callout>
      ) : null}

      <Card>
        <CardHead title="Position in the Plan" />
        <dl>
          <Row
            k="Stage"
            v={
              <span className="inline-flex items-center gap-2">
                <Tag>
                  <Icon name={STAGE_ICON[step.stage]} size={10} className="me-1" />
                  {STAGE_TITLE[step.stage]}
                </Tag>
                <span className="text-xs text-ink-500">{STAGE_LEDE[step.stage]}</span>
              </span>
            }
          />
          <Row
            k="Status"
            v={
              <StatusPill tone={STATE_TONE[step.state]} icon={STATE_ICON[step.state]}>
                {STATE_LABEL[step.state]}
              </StatusPill>
            }
          />
          <Row
            k="Downstream Steps"
            v={
              step.unblocks > 0 ? (
                <span className="tabular-nums">{step.unblocks}</span>
              ) : (
                'None — completing this step does not unblock another step'
              )
            }
          />
          {/* step ids are Latin identifiers, so the run is isolated */}
          <Row k="Step ID" v={<span className="ltr">{step.id}</span>} mono />
        </dl>
        <p className="mt-3 max-w-prose text-xs leading-relaxed text-ink-500">
          Status is derived automatically from live workspace data. There is no manual &ldquo;Mark complete&rdquo; button:
          this step transitions to Completed as soon as its condition is met.
        </p>
      </Card>

      {dependsOn.length > 0 ? <StepList title="Prerequisites" sub="Complete these first" steps={dependsOn} /> : null}
      {unlocks.length > 0 ? <StepList title="Unlocks" sub="Steps waiting on this" steps={unlocks} /> : null}
    </>
  );
}

/** one labelled fact, on the dotted rule every key/value list in the app uses */
function Row({ k, v, mono = false }: { k: string; v: ReactNode; mono?: boolean }) {
  return (
    <div className="rule-dotted flex items-baseline justify-between gap-3 py-[7px]">
      <dt className="text-xs text-ink-500">{k}</dt>
      <dd className={cn('min-w-0 text-end', mono ? 'font-mono text-mono-lg text-ink-700' : 'text-body text-ink-900')}>
        {v}
      </dd>
    </div>
  );
}

/**
 * Neighbouring steps as rows that ARE links. A plain `<Card>` with explicit row
 * anchors rather than a `LinkCard`, because each row targets a different step and
 * a card can only be one link.
 */
function StepList({ title, sub, steps }: { title: string; sub: string; steps: PlanStep[] }) {
  return (
    <Card>
      <CardHead title={title} sub={sub} />
      <div>
        {steps.map((s) => (
          <Link
            key={s.id}
            href={`/opportunities/${s.id}`}
            className="rule-dotted group/row flex items-center justify-between gap-3 py-[9px]"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body font-medium group-hover/row:text-brand-600">{s.title}</span>
              <span className="mt-[2px] block truncate text-xs text-ink-500">{s.reason}</span>
            </span>
            <StatusPill tone={STATE_TONE[s.state]} icon={STATE_ICON[s.state]}>
              {STATE_LABEL[s.state]}
            </StatusPill>
          </Link>
        ))}
      </div>
    </Card>
  );
}
