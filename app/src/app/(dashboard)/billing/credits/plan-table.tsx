'use client';

import type { ReactElement, ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { group } from '@/lib/format';
import {
  ALL_CAPABILITIES,
  CAPABILITY_LABEL_AR,
  CAPABILITY_LABEL_EN,
  PLAN_ORDER,
  hasCapability,
  monthlyReelAllowance,
  planFor,
} from '@/lib/plans/catalog';
import { usePrefs } from '@/lib/prefs';
import type { Tier } from '@/lib/types';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';

export function PlanTable({ current }: { current: Tier }): ReactElement {
  const { locale } = usePrefs();
  const isAr = locale === 'ar';
  const plans = PLAN_ORDER.map(planFor);
  const capLabels = isAr ? CAPABILITY_LABEL_AR : CAPABILITY_LABEL_EN;

  return (
    <Card>
      <CardHead
        title={isAr ? 'مقارنة الباقات' : 'Plan Comparison'}
        sub={isAr ? `${group(plans.length, locale)} باقات` : `${group(plans.length, locale)} tiers`}
      />

      {/* the table scrolls inside its own box; the page never scrolls sideways */}
      <div className="-mx-1 overflow-x-auto px-1">
        <table className="w-full min-w-[520px] border-collapse text-start">
          <caption className="sr-only">
            {isAr
              ? 'مقارنة حدود وإمكانات الباقات الثلاث'
              : 'Comparison of limits and capabilities across all three plans'}
          </caption>
          <thead>
            <tr>
              <th scope="col" className="w-[40%] p-2 text-start align-bottom">
                <span className="eyebrow">{isAr ? 'البند' : 'Feature / Limit'}</span>
              </th>
              {plans.map((plan) => (
                <th
                  key={plan.id}
                  scope="col"
                  className={cn(
                    'rounded-t-in p-2 text-start align-bottom',
                    plan.id === current && 'bg-brand-50',
                  )}
                >
                  <span
                    className={cn(
                      'block text-card font-semibold',
                      plan.id === current ? 'text-brand-600' : 'text-ink-900',
                    )}
                  >
                    {isAr ? plan.nameAr : plan.nameEn}
                  </span>
                  <span className="mt-1 block text-xs text-ink-500">
                    {isAr ? plan.priceNoteAr : plan.priceNoteEn}
                  </span>
                  {plan.id === current ? (
                    <span className="mt-1 block font-mono text-mono-sm uppercase tracking-wide text-brand-600">
                      {isAr ? 'باقتك الحالية' : 'Current Plan'}
                    </span>
                  ) : null}
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            <Row
              label={isAr ? 'فيديوهات المصدر شهريًا' : 'Monthly Source Videos'}
              current={current}
              note={isAr ? 'الحد المطبَّق' : 'Machine-enforced quota'}
            >
              {plans.map((plan) => (
                <Figure key={plan.id}>{group(plan.monthlySourceVideos, locale)}</Figure>
              ))}
            </Row>

            <Row
              label={isAr ? 'مقاطع من كل فيديو' : 'Reels per Source Video'}
              current={current}
              note={isAr ? 'داخل مسار n8n' : 'Inside n8n workflow'}
            >
              {plans.map((plan) => (
                <Figure key={plan.id}>{group(plan.reelsPerSourceVideo, locale)}</Figure>
              ))}
            </Row>

            <Row label={isAr ? 'إجمالي المقاطع شهريًا' : 'Total Monthly Reels'} current={current}>
              {plans.map((plan) => (
                <Figure key={plan.id}>{group(monthlyReelAllowance(plan), locale)}</Figure>
              ))}
            </Row>

            <Row
              label={isAr ? 'المقاعد' : 'Workspace Seats'}
              current={current}
              note={isAr ? 'الدعوات غير مبنية بعد' : 'Invitations planned'}
            >
              {plans.map((plan) => (
                <Figure key={plan.id}>{group(plan.seats, locale)}</Figure>
              ))}
            </Row>

            {ALL_CAPABILITIES.map((capability) => (
              <Row key={capability} label={capLabels[capability]} current={current}>
                {plans.map((plan) => (
                  <Mark key={plan.id} on={hasCapability(plan, capability)} isAr={isAr} />
                ))}
              </Row>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Row({
  label,
  note,
  current,
  children,
}: {
  label: string;
  note?: string;
  current: Tier;
  children: ReactNode[];
}): ReactElement {
  return (
    <tr className="border-t border-ink-150">
      <th scope="row" className="p-2 text-start align-top font-normal">
        <span className="block text-body text-ink-700">{label}</span>
        {note ? <span className="mt-[2px] block text-xs text-ink-400">{note}</span> : null}
      </th>
      {PLAN_ORDER.map((id, index) => (
        <td key={id} className={cn('p-2 align-top', id === current && 'bg-brand-50')}>
          {children[index]}
        </td>
      ))}
    </tr>
  );
}

function Figure({ children }: { children: ReactNode }): ReactElement {
  return <span className="font-mono text-mono-lg tabular-nums text-ink-900">{children}</span>;
}

/** a tick or a dash — never colour alone, and never an empty cell */
function Mark({ on, isAr }: { on: boolean; isAr: boolean }): ReactElement {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-[5px] text-xs',
        on ? 'text-success-ink' : 'text-ink-400',
      )}
    >
      <Icon name={on ? 'check' : 'minus'} size={13} strokeWidth={2} />
      {on ? (isAr ? 'متاح' : 'Included') : isAr ? 'غير مشمول' : 'Not included'}
    </span>
  );
}

