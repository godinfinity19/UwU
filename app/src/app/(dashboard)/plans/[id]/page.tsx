'use client';

import { notFound, useParams } from 'next/navigation';

import { cn } from '@/lib/cn';
import { money } from '@/lib/format';
import { usePrefs, useT } from '@/lib/prefs';
import { useStudio } from '@/lib/studio/provider';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { Callout } from '@/components/ui/Callout';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { PartialNotice } from '@/components/ui/States';

/**
 * One plan: the observation that produced it, its steps, and its shape.
 *
 * A client route because the plan comes from the request-level snapshot the
 * dashboard layout already loaded — reading it again on the server would be a
 * second source of truth for the same rows.
 *
 * Everything here is a **reading**. There is no action to add a plan, tick a step
 * or change a budget, so nothing on this page is dressed as a control: the step
 * markers are markers, not checkboxes, and the gap is stated where the reader
 * would otherwise go looking for the missing button.
 */
export default function PlanPage(): JSX.Element {
  const params = useParams<{ id: string }>();
  const { view, degraded } = useStudio();
  const { currency, fx, locale } = usePrefs();
  const t = useT();

  const plan = view.data.plans.find((p) => p.id === params.id);

  if (!plan) {
    /**
     * A missing plan is not always a wrong address. Until migration `0010` lands,
     * the whole table reads empty — so a bare 404 here would blame the URL for a
     * schema that was never deployed, and throw the reader out of the shell to
     * hunt for a link that is not broken. Once the table exists, an unknown id is
     * a genuine 404 again.
     */
    if (!degraded.includes('plans')) notFound();

    return (
      <>
        <PageHeader title={t('plans.title')} back={{ href: '/plans', label: t('plans.title') }} />
        <RevealBlock>
          <Card>
            <Callout icon="info" tone="info" title="مفيش خطة على الرابط ده">
              جدول الخطط مش منشور في قاعدة البيانات لسه، فمفيش خطة تتقرأ بالرابط ده ولا بأي رابط
              تاني. ده مش غلط في العنوان.
            </Callout>
          </Card>
        </RevealBlock>
      </>
    );
  }

  const done = plan.steps.filter((s) => s.done).length;
  const complete = done === plan.steps.length;
  const percent = Math.round((done / plan.steps.length) * 100);

  return (
    <>
      <PageHeader title={plan.title} back={{ href: '/plans', label: t('plans.title') }} />

      <RevealBlock>
        <Callout icon="info" tone="info" title={t('plans.basedOn')}>
          {plan.basedOn}
        </Callout>
      </RevealBlock>

      {/* 8 · 4 — the work, then its shape */}
      <RevealGroup className="grid gap-4 lg:grid-cols-12">
        <RevealItem className="flex lg:col-span-8">
          <Card>
            <CardHead
              title={t('plans.steps')}
              sub={t('plans.stepsCount', { done, total: plan.steps.length })}
            />

            <Meter value={percent} complete={complete} className="mb-4" />

            <ol className="flex flex-col">
              {plan.steps.map((step, i) => (
                <li key={step.label} className="rule-dotted flex items-start gap-3 py-[10px]">
                  {/* a marker, deliberately not a checkbox — see the note below */}
                  <span
                    className={cn(
                      'mt-px grid h-5 w-5 shrink-0 place-items-center rounded-full border',
                      step.done
                        ? 'border-success-ink bg-success-ink text-white'
                        : 'border-ink-200 text-ink-500',
                    )}
                  >
                    {step.done ? (
                      <Icon name="check" size={11} strokeWidth={2.4} />
                    ) : (
                      <span className="font-mono text-mono-sm tabular-nums">{i + 1}</span>
                    )}
                  </span>
                  <span
                    className={cn(
                      'min-w-0 flex-1 text-body leading-relaxed',
                      step.done ? 'text-ink-500 line-through' : 'text-ink-900',
                    )}
                  >
                    {step.label}
                  </span>
                </li>
              ))}
            </ol>

            <PartialNotice what="الخطوات للقراءة بس — مفيش إجراء بيعلّم خطوة كمنفّذة لسه، فمفيش مربّع اختيار هنا يوهمك إنه بيحفظ." />
          </Card>
        </RevealItem>

        <RevealItem className="flex lg:col-span-4">
          <Card>
            <CardHead title="التفاصيل" />
            <dl>
              <KV k={t('plans.horizon')} v={plan.horizon} />
              <KV
                k={t('plans.budget')}
                v={plan.budgetUsd === 0 ? 'بدون تكلفة' : money(fx(plan.budgetUsd), currency, locale)}
                mono
              />
              <KV k={t('plans.progress')} v={`${percent}%`} mono />
              <KV k={t('plans.remaining')} v={String(plan.steps.length - done)} mono />
            </dl>
          </Card>
        </RevealItem>
      </RevealGroup>
    </>
  );
}

/**
 * A label/value row. The design source imported this from a prototype `Bits`
 * collection that was deliberately not landed, so it matches the one the
 * overview's automation card draws inline instead.
 *
 * No bidi isolation on the value: `money()` goes through `Intl`, which already
 * emits the marks the string needs (EGP carries an RLM), and `direction: ltr` on
 * a block element is the mistake `globals.css` warns about. Bare integers and
 * percentages resolve correctly on their own under UAX#9.
 */
function KV({ k, v, mono = false }: { k: string; v: string; mono?: boolean }): JSX.Element {
  return (
    <div className="rule-dotted flex items-baseline justify-between gap-3 py-[6px]">
      <dt className="text-xs text-ink-500">{k}</dt>
      <dd
        className={cn('shrink-0', mono ? 'font-mono text-mono-lg text-ink-700 tabular-nums' : 'text-body text-ink-900')}
      >
        {v}
      </dd>
    </div>
  );
}

/** the same bar the index draws — see the note there for why it is local */
function Meter({
  value,
  complete,
  className,
}: {
  value: number;
  complete: boolean;
  className?: string;
}): JSX.Element {
  return (
    <span aria-hidden className={cn('block h-[7px] overflow-hidden rounded-full bg-ink-100', className)}>
      <span
        className={cn(
          'block h-full rounded-full transition-[width] duration-620 ease-brand',
          complete ? 'bg-success-ink' : 'bg-brand-500',
        )}
        style={{ width: value === 0 ? 0 : `${Math.max(value, 3)}%` }}
      />
    </span>
  );
}
