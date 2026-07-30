'use client';

import { cn } from '@/lib/cn';
import { money } from '@/lib/format';
import { usePrefs, useT } from '@/lib/prefs';
import { useStudio } from '@/lib/studio/provider';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { ButtonLink } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { Card, CardHead, GoDot, LinkCard } from '@/components/ui/Card';
import { Tag } from '@/components/ui/Pill';

/**
 * The plans index.
 *
 * On every real workspace this list is empty right now: `plans` arrives with
 * migration `0010`, so the loader degrades the read and hands the page `[]`. That
 * makes the absence the page's **normal** state, not its edge case — which is why
 * it names the reason and points at the surface that does the same job today,
 * instead of drawing a dashed box with an action that would go nowhere.
 */
export default function PlansPage(): JSX.Element {
  const { view, degraded } = useStudio();
  const { currency, fx, locale } = usePrefs();
  const t = useT();

  const plans = view.data.plans;
  /* Two different absences, and only the loader can tell them apart: the table is
     not deployed, or it is there and holds nothing. It already decided. */
  const tableAbsent = degraded.includes('plans');

  if (plans.length === 0) {
    return (
      <>
        <PageHeader title={t('plans.title')} lede={t('plans.lede')} />

        <RevealBlock>
          <Card>
            <CardHead title={t('plans.empty')} />

            <Callout icon="info" tone="info" title="الخطط لسه مش منفّذة">
              {tableAbsent
                ? 'جدول الخطط مش منشور في قاعدة البيانات لسه، فالصفحة دي بتقرأ فاضي على أي حساب. ومفيش إجراء لإنشاء خطة ولا لتعليم خطوة كمنفّذة — أول ما ينزل، الخطط هتظهر هنا من نفسها.'
                : 'مفيش إجراء لإنشاء خطة لسه، فالصفحة دي بتقرأ الخطط الموجودة في قاعدة البيانات وبتعرضها للقراءة بس.'}
            </Callout>

            <p className="mt-4 max-w-prose text-body leading-relaxed text-ink-500">
              أقرب حاجة شغّالة لفكرة الخطة هي «الفرص»: محرّك القواعد بيقرأ نفس البيانات، بيقول
              الخطوة الجايّة وليه، وكل فرصة عليها إجراء حقيقي.
            </p>

            <div className="mt-4">
              <ButtonLink href="/overview" variant="solid" size="sm" iconAfter="arrow-right">
                شوف الفرص المفتوحة
              </ButtonLink>
            </div>
          </Card>
        </RevealBlock>
      </>
    );
  }

  return (
    <>
      <PageHeader title={t('plans.title')} lede={t('plans.lede')} />

      <RevealGroup className="grid gap-4 lg:grid-cols-3">
        {plans.map((plan) => {
          const done = plan.steps.filter((s) => s.done).length;
          const complete = done === plan.steps.length;
          const percent = Math.round((done / plan.steps.length) * 100);

          return (
            /* `flex` so the card's own `flex-1` can stretch it — three plans with
               different-length observations still end up one row of equal cards. */
            <RevealItem key={plan.id} className="flex">
              <LinkCard href={`/plans/${plan.id}`} label={plan.title} className="gap-3">
                <span className="flex items-start justify-between gap-3">
                  <span className="min-w-0 text-card font-semibold leading-snug">{plan.title}</span>
                  <GoDot />
                </span>

                {/* every plan states the observation that produced it */}
                <span className="block text-xs leading-relaxed text-ink-500">
                  <span className="eyebrow">{t('plans.basedOn')}</span> {plan.basedOn}
                </span>

                <span className="mt-auto flex flex-col gap-2 pt-2">
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-mono-lg text-ink-700 tabular-nums">
                      {t('plans.stepsCount', { done, total: plan.steps.length })}
                    </span>
                    <span className="font-mono text-mono-lg text-ink-700 tabular-nums">
                      {percent}%
                    </span>
                  </span>
                  <Meter value={percent} complete={complete} />
                </span>

                <span className="flex flex-wrap items-center gap-2 border-t border-ink-150 pt-3">
                  <Tag>{plan.horizon}</Tag>
                  <span className="ms-auto font-mono text-mono-lg text-ink-700 tabular-nums">
                    {plan.budgetUsd === 0 ? 'بدون تكلفة' : money(fx(plan.budgetUsd), currency, locale)}
                  </span>
                </span>
              </LinkCard>
            </RevealItem>
          );
        })}
      </RevealGroup>
    </>
  );
}

/**
 * The progress bar.
 *
 * The design source imported this from a prototype `Bits` collection that was
 * deliberately not landed, so it is rebuilt from the bar the overview's status
 * card already draws — same geometry, same track, same easing, so the two read as
 * one component. `<span>` throughout because it renders inside an anchor.
 *
 * Hidden from assistive tech: the count and the percentage sit directly above it,
 * so announcing it again would only repeat them.
 */
function Meter({ value, complete }: { value: number; complete: boolean }): JSX.Element {
  return (
    <span aria-hidden className="block h-[7px] overflow-hidden rounded-full bg-ink-100">
      <span
        className={cn(
          'block h-full rounded-full transition-[width] duration-620 ease-brand',
          complete ? 'bg-success-ink' : 'bg-brand-500',
        )}
        /* a 1% plan still has to be visibly non-zero, and a 0% plan visibly zero */
        style={{ width: value === 0 ? 0 : `${Math.max(value, 3)}%` }}
      />
    </span>
  );
}
