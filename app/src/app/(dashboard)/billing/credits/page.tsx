'use client';

import type { ReactElement, ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { group, money } from '@/lib/format';
import { usePrefs, useT } from '@/lib/prefs';
import { useStudio, type SectionState } from '@/lib/studio/provider';
import type { UsageLine } from '@/lib/types';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { ButtonLink } from '@/components/ui/Button';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';
import { Empty, ErrorState, Loading, PartialNotice, SkelBlock, SkelLine } from '@/components/ui/States';

/**
 * Usage and cost.
 *
 * Metered lines are shown against their included allowance, because "38 GB" is
 * not information — "38 of 10 GB included" is. Anything over the allowance is
 * priced at its real unit rate, so the monthly total on this page is the same
 * number the overview card shows, computed once in `deriveCosts`.
 *
 * The design source rendered those figures unconditionally, which was safe
 * against a seed that always carried usage rows. Here `usage_lines` is not
 * migrated yet and `tools.in_use` is not a column, so every figure is genuinely
 * 0 — and a grid of zeroes reads as "the product is broken", not as "nothing has
 * been spent". So the page defers to `stateOf('costs')` and states the absence,
 * exactly as the overview's CostCard does.
 */

/* Skeleton slots — the finished geometry is 4 stats and 3 usage rows, so the
   loading state has to claim the same space rather than collapse. */
const STRIP_SLOTS = [0, 1, 2, 3];
const LINE_SLOTS = [0, 1, 2];

export default function CreditsPage(): ReactElement {
  const { stateOf } = useStudio();
  const t = useT();
  const state = stateOf('costs');
  /* `partial` is in the union but `costs` never returns it; treating it as
     measured keeps a future partial read rendering its numbers instead of
     falling into the "nothing recorded" story, which would be a lie. */
  const measured = state === 'ready' || state === 'partial';

  return (
    <>
      <PageHeader
        title={t('nav.credits')}
        lede="اللي اتصرف فعلًا الشهر ده، مقابل المسموح في كل خدمة."
        actions={
          <ButtonLink href="/tools" variant="outline" icon="tool">
            {t('tools.title')}
          </ButtonLink>
        }
      />

      {measured ? (
        <>
          <RevealBlock>
            <CostStrip />
          </RevealBlock>
          <UsageLines />
        </>
      ) : (
        <RevealBlock>
          <NoReading state={state} />
        </RevealBlock>
      )}

      <RevealBlock>
        <Method />
      </RevealBlock>
    </>
  );
}

/* ── the strip ───────────────────────────────────────────────────────────── */

function CostStrip(): ReactElement {
  const { view } = useStudio();
  const { currency, fx, locale } = usePrefs();
  const t = useT();
  const cost = view.costs;
  const over = view.data.usage.filter((u) => u.used > u.included);

  return (
    <Card>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat
          k={t('tools.stat.actual')}
          v={money(fx(cost.actualUsd), currency, locale)}
          d={t('tools.stat.actualSub')}
        />
        <Stat
          k="بنود فوق المسموح"
          v={group(over.length, locale)}
          d={over.length > 0 ? 'بتتحاسب بالوحدة' : 'كله داخل الحد'}
          tone={over.length > 0 ? 'warn' : 'ok'}
        />
        <Stat
          k={t('tools.stat.inUse')}
          v={group(cost.inUse.length, locale)}
          d={t('unit.outOf', { n: view.data.tools.length })}
        />
        <Stat
          k={t('tools.stat.ceiling')}
          v={money(fx(cost.ceilingUsd), currency, locale)}
          d={t('tools.stat.ceilingSub')}
        />
      </dl>
    </Card>
  );
}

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

/* ── the lines ───────────────────────────────────────────────────────────── */

function UsageLines(): ReactElement {
  const lines = useStudio().view.data.usage;

  /* Reachable once `tools.in_use` exists but no usage has been metered: the
     stack has a ceiling worth showing while the lines are still absent. */
  if (lines.length === 0) {
    return (
      <RevealBlock>
        <Card>
          <CardHead title="بنود الاستهلاك" />
          <Empty
            icon="credits"
            headline="مفيش بنود استهلاك مسجّلة"
            body="الأدوات متعلّمة إنها شغّالة، لكن مفيش قراءة استهلاك لسه — أول قراءة هتبان هنا كسطر جانب المسموح بتاعه."
          />
        </Card>
      </RevealBlock>
    );
  }

  return (
    <RevealGroup className="flex flex-col gap-3">
      {lines.map((line) => (
        <RevealItem key={line.id}>
          <UsageRow line={line} />
        </RevealItem>
      ))}
    </RevealGroup>
  );
}

function UsageRow({ line }: { line: UsageLine }): ReactElement {
  const { currency, fx, locale } = usePrefs();

  const isOver = line.used > line.included;
  /* An allowance of zero is consumed by definition — dividing by it would give
     Infinity and a bar that never fills. */
  const consumedPct = line.included === 0 ? 100 : Math.min(200, (line.used / line.included) * 100);
  const overageUsd = Math.max(0, line.used - line.included) * line.unitCostUsd;
  /* A line with no real allowance is billed on every unit, not on the excess. */
  const billedUsd = overageUsd > 0 ? overageUsd : line.included <= 1 ? line.unitCostUsd * line.used : 0;

  return (
    <Card>
      <div className="flex flex-wrap items-baseline gap-3">
        <h2 className="text-card font-semibold">{line.label}</h2>
        <span className="eyebrow">{line.vendor}</span>
        <span
          className={cn(
            'ms-auto font-mono text-mono-lg tabular-nums',
            isOver ? 'text-warning-ink' : 'text-ink-900',
          )}
        >
          {/* the fraction is a fixed LTR notation; the unit is data and may be
              Arabic, so it stays in the ambient direction outside the isolate */}
          <span className="ltr-num">
            {group(line.used, locale)} / {group(line.included, locale)}
          </span>{' '}
          {line.unit}
        </span>
      </div>

      <Meter className="mt-3" value={Math.min(100, consumedPct)} tone={isOver ? 'warn' : 'brand'} />

      <div className="mt-3 flex flex-wrap items-center gap-3">
        {isOver ? (
          <StatusPill tone="warn">
            فوق المسموح بـ<span className="ltr-num">{group(line.used - line.included, locale)}</span> {line.unit}
          </StatusPill>
        ) : (
          <StatusPill tone="ok">داخل الحد</StatusPill>
        )}
        <span className="ms-auto font-mono text-mono-lg tabular-nums text-ink-700">
          {billedUsd > 0 ? money(fx(billedUsd), currency, locale) : '—'}
        </span>
      </div>
    </Card>
  );
}

/** the allowance bar — the fill is clipped at 100% and the excess is said in words */
function Meter({
  value,
  tone = 'brand',
  className,
}: {
  value: number;
  tone?: 'brand' | 'warn';
  className?: string;
}): ReactElement {
  return (
    <span className={cn('block h-[6px] w-full overflow-hidden rounded-full bg-ink-150', className)}>
      <span
        className={cn(
          'block h-full rounded-full transition-[width] duration-620 ease-brand',
          tone === 'warn' ? 'bg-warning-ink' : 'bg-brand-500',
        )}
        style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
      />
    </span>
  );
}

/* ── nothing measured yet ────────────────────────────────────────────────── */

function NoReading({ state }: { state: SectionState }): ReactElement {
  const { retry, degraded } = useStudio();
  const t = useT();

  if (state === 'loading') return <CreditsSkeleton />;

  if (state === 'error') {
    return (
      <ErrorState
        headline="مش قادرين نحمّل الاستهلاك"
        cause="قراءة بنود الاستهلاك رجعت بخطأ من قاعدة البيانات."
        onRetry={retry}
      />
    );
  }

  return (
    <Card>
      <CardHead title={t('tools.title')} />
      <Empty
        icon="tool"
        headline="مفيش تكلفة مسجّلة لسه"
        body="علّم الأدوات اللي بتستخدمها فعلًا، وسجّل الاستهلاك، وهنحسب تكلفة الشهر الحقيقية هنا."
        action={{ label: 'افتح الأدوات', href: '/tools' }}
      />
      {/* The loader records a table it could not find. Saying so is the
          difference between "فاضي" and "مكسور" — and it disappears by itself
          the moment the migration lands, because it is read state, not copy. */}
      {degraded.includes('usage_lines') ? (
        <PartialNotice what="جدول بنود الاستهلاك لسه مش منزّل على قاعدة البيانات — علشان كده الصفحة فاضية، وبتقول كده بدل ما تعرض أصفار." />
      ) : null}
    </Card>
  );
}

function CreditsSkeleton(): ReactElement {
  return (
    <Loading label="الاستهلاك">
      <Card>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {STRIP_SLOTS.map((slot) => (
            <div key={slot} className="min-w-0">
              <SkelLine w={72} h={8} />
              <SkelBlock className="mt-2 h-[22px] w-[80%]" />
              <SkelLine w="60%" h={7} className="mt-2" />
            </div>
          ))}
        </div>
      </Card>
      {LINE_SLOTS.map((slot) => (
        <SkelBlock key={slot} className="h-[104px] w-full" />
      ))}
    </Loading>
  );
}

/* ── how the number is built ─────────────────────────────────────────────── */

function Method(): ReactElement {
  return (
    <Card>
      <CardHead title="إزاي بيتحسب" />
      <p className="max-w-prose text-body leading-relaxed text-ink-600">
        كل بند بيتقارن بالمسموح بتاعه، والزيادة بس هي اللي بتتسعّر بسعر الوحدة الحقيقي. مجموع الصفحة دي هو نفسه
        الرقم اللي في كارت التكلفة في «نظرة عامة» — محسوب مرة واحدة في{' '}
        <code className="ltr-num font-mono">deriveCosts</code>.
      </p>
      <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-ink-500">
        <Icon name="info" size={13} className="mt-[2px] shrink-0" />
        <span>
          خروج <span className="ltr">R2</span> صفر بالتصميم — دي الميزة الأساسية اللي خلّتنا نختاره. علشان كده
          الروابط الموقّعة الصادرة ليها عمود استهلاك بس من غير تكلفة.
        </span>
      </p>
    </Card>
  );
}
