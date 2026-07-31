'use client';

import type { ReactElement, ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { group } from '@/lib/format';
import {
  ALL_CAPABILITIES,
  CAPABILITY_LABEL_AR,
  PLAN_ORDER,
  hasCapability,
  monthlyReelAllowance,
  planFor,
} from '@/lib/plans/catalog';
import { usePrefs } from '@/lib/prefs';
import type { Tier } from '@/lib/types';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';

/**
 * The comparison, built entirely from `lib/plans/catalog`.
 *
 * Nothing is typed twice: add a plan or a capability there and this table grows a
 * column or a row. That matters more than usual here, because the allowance in
 * the first row is the same literal the server admits jobs against — a table that
 * kept its own copy would eventually promise a number the gate does not honour.
 *
 * The six software capabilities are identical on every plan on purpose (see the
 * catalogue's header): the code gates none of them, so ticking one only for a
 * paid tier would be a lie with a checkmark next to it. Only the two lines that
 * a human fulfils off-platform actually vary.
 */
export function PlanTable({ current }: { current: Tier }): ReactElement {
  const { locale } = usePrefs();
  const plans = PLAN_ORDER.map(planFor);

  return (
    <Card>
      <CardHead title="مقارنة الباقات" sub={`${group(plans.length, locale)} باقات`} />

      {/* the table scrolls inside its own box; the page never scrolls sideways */}
      <div className="-mx-1 overflow-x-auto px-1">
        <table className="w-full min-w-[520px] border-collapse text-start">
          <caption className="sr-only">مقارنة حدود وإمكانات الباقات الثلاث</caption>
          <thead>
            <tr>
              <th scope="col" className="w-[40%] p-2 text-start align-bottom">
                <span className="eyebrow">البند</span>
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
                    {plan.nameAr}
                  </span>
                  <span className="mt-1 block text-xs text-ink-500">{plan.priceNoteAr}</span>
                  {plan.id === current ? (
                    <span className="mt-1 block font-mono text-mono-sm uppercase tracking-wide text-brand-600">
                      باقتك الحالية
                    </span>
                  ) : null}
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            <Row label="فيديوهات المصدر شهريًا" current={current} note="الحد المطبَّق">
              {plans.map((plan) => (
                <Figure key={plan.id}>{group(plan.monthlySourceVideos, locale)}</Figure>
              ))}
            </Row>

            <Row label="مقاطع من كل فيديو" current={current} note="داخل مسار n8n">
              {plans.map((plan) => (
                <Figure key={plan.id}>{group(plan.reelsPerSourceVideo, locale)}</Figure>
              ))}
            </Row>

            <Row label="إجمالي المقاطع شهريًا" current={current}>
              {plans.map((plan) => (
                <Figure key={plan.id}>{group(monthlyReelAllowance(plan), locale)}</Figure>
              ))}
            </Row>

            <Row label="المقاعد" current={current} note="الدعوات غير مبنية بعد">
              {plans.map((plan) => (
                <Figure key={plan.id}>{group(plan.seats, locale)}</Figure>
              ))}
            </Row>

            {ALL_CAPABILITIES.map((capability) => (
              <Row key={capability} label={CAPABILITY_LABEL_AR[capability]} current={current}>
                {plans.map((plan) => (
                  <Mark key={plan.id} on={hasCapability(plan, capability)} />
                ))}
              </Row>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/**
 * A row, with the current plan's column tinted the whole way down — the tint is
 * what lets the reader follow one column through fourteen rows without a ruler.
 */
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
function Mark({ on }: { on: boolean }): ReactElement {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-[5px] text-xs',
        on ? 'text-success-ink' : 'text-ink-400',
      )}
    >
      <Icon name={on ? 'check' : 'minus'} size={13} strokeWidth={2} />
      {on ? 'متاح' : 'غير مشمول'}
    </span>
  );
}
