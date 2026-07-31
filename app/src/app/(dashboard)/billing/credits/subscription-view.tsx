'use client';

import type { ReactElement, ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { currentMonth, fullDate, group } from '@/lib/format';
import { monthlyReelAllowance, nextPlanAfter, planFor } from '@/lib/plans/catalog';
import type { QuotaVerdict } from '@/lib/plans/quota';
import { usePrefs } from '@/lib/prefs';
import { useStudio } from '@/lib/studio/provider';
import { RevealBlock } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { ButtonLink } from '@/components/ui/Button';
import { Callout } from '@/components/ui/Callout';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';
import { Empty, ErrorState, Loading, SkelBlock, SkelLine } from '@/components/ui/States';
import { PlanTable } from './plan-table';

/**
 * ════════════════════════════════════════════════════════════════════════════
 *  Subscription and usage.
 * ════════════════════════════════════════════════════════════════════════════
 *
 * The page used to be a second copy of the tools-and-cost strip, which `/tools`
 * already owns. It now answers the question its own nav entry asks: **which plan
 * is this workspace on, how much of the month it has spent, and what happens at
 * the limit.**
 *
 * Three properties are deliberate and worth keeping:
 *
 *  1. **The number on this page is the number that admits the next job.** `used`
 *     and `limit` come from `checkMonthlyQuota` on the server — the same function
 *     the pipeline's choke point calls — rather than being counted again here.
 *     A usage page that disagrees with the gate is worse than no usage page.
 *
 *  2. **The tier comes from the studio snapshot.** `useStudio()` already carries
 *     `settings.tier`, resolved through the one mapper that decides what an
 *     unrecognised value means, so the plate in the rail and the plan card here
 *     cannot drift apart.
 *
 *  3. **There is no checkout, and the page says so.** No Stripe, no Paddle, no
 *     webhook, no env var — nothing in this codebase can take money. The upgrade
 *     block is therefore a real contact route, never a button that pretends to
 *     start a purchase.
 */

const SUPPORT_EMAIL = 'godinfinity19@gmail.com';

export function SubscriptionView({
  quota,
  failure,
}: {
  /** null when the count could not be read — `failure` then carries the reason */
  quota: QuotaVerdict | null;
  failure: string | null;
}): ReactElement {
  const { view } = useStudio();
  const plan = planFor(view.data.settings.tier);

  return (
    <>
      <PageHeader
        title="الاشتراك والاستهلاك"
        lede="باقتك الحالية، وما استهلكته منها هذا الشهر، والفرق بين الباقات."
        actions={
          <ButtonLink href="/tools" variant="outline" icon="tool">
            تكاليف الأدوات
          </ButtonLink>
        }
      />

      <RevealBlock>
        <PlanCard planId={plan.id} />
      </RevealBlock>

      <RevealBlock>
        <UsageCard quota={quota} failure={failure} />
      </RevealBlock>

      <RevealBlock>
        <EnforcementNote />
      </RevealBlock>

      <RevealBlock>
        <PlanTable current={plan.id} />
      </RevealBlock>

      <RevealBlock>
        <UpgradeCard planId={plan.id} />
      </RevealBlock>
    </>
  );
}

/* ── the plan ────────────────────────────────────────────────────────────── */

function PlanCard({ planId }: { planId: ReturnType<typeof planFor>['id'] }): ReactElement {
  const { locale } = usePrefs();
  const plan = planFor(planId);

  return (
    <Card tone="ink">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="eyebrow text-white/50">الباقة الحالية</p>
          <h2 className="mt-2 text-hero font-semibold">{plan.nameAr}</h2>
          <p className="mt-2 max-w-prose text-body leading-relaxed text-white/70">{plan.taglineAr}</p>
        </div>
        <span className="shrink-0 rounded-full border border-white/20 bg-white/10 px-3 py-[5px] text-xs font-medium text-white/85">
          {plan.priceNoteAr}
        </span>
      </div>

      <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3">
        <InkFigure
          k="فيديو مصدر شهريًا"
          v={group(plan.monthlySourceVideos, locale)}
          d="الحد الذي تفرضه اللوحة"
        />
        <InkFigure
          k="مقاطع شهريًا"
          v={group(monthlyReelAllowance(plan), locale)}
          d={`${group(plan.reelsPerSourceVideo, locale)} من كل فيديو`}
        />
        <InkFigure k="المقاعد" v={group(plan.seats, locale)} d="الدعوات غير مبنية بعد" />
      </dl>
    </Card>
  );
}

function InkFigure({ k, v, d }: { k: string; v: ReactNode; d: string }): ReactElement {
  return (
    <div className="min-w-0">
      <dt className="eyebrow text-white/50">{k}</dt>
      <dd>
        <p className="mt-2 truncate text-stat font-bold tabular-nums text-white">{v}</p>
        <p className="mt-1 truncate text-xs text-white/55">{d}</p>
      </dd>
    </div>
  );
}

/* ── this month ──────────────────────────────────────────────────────────── */

function UsageCard({
  quota,
  failure,
}: {
  quota: QuotaVerdict | null;
  failure: string | null;
}): ReactElement {
  const { locale } = usePrefs();
  /* `stateOf` reports `loading` for every section while `retry()` is in flight,
     which is the only loading this page has — the counts arrive with the HTML. */
  const { stateOf, retry } = useStudio();

  if (stateOf('sources') === 'loading') return <UsageSkeleton />;

  if (quota === null) {
    return (
      <Card>
        <CardHead title="استهلاك هذا الشهر" />
        <ErrorState
          headline="تعذّر قراءة استهلاك الشهر"
          cause={failure ?? 'لم يُرجِع الخادم سببًا.'}
          onRetry={retry}
        />
      </Card>
    );
  }

  const spent = !quota.allowed;
  /* An allowance of zero would divide to Infinity; no plan has one, but the bar
     must not depend on that staying true. */
  const filledPct = quota.limit === 0 ? 100 : Math.min(100, (quota.used / quota.limit) * 100);

  return (
    <Card>
      <CardHead title="استهلاك هذا الشهر" sub={currentMonth(locale)}>
        <StatusPill tone={spent ? 'warn' : 'ok'}>{spent ? 'استُهلك الحد' : 'ضمن الحد'}</StatusPill>
      </CardHead>

      <div className="flex flex-wrap items-baseline gap-3">
        <span className="text-body text-ink-600">فيديوهات المصدر</span>
        <span
          className={cn(
            'ms-auto font-mono text-mono-lg tabular-nums',
            spent ? 'text-warning-ink' : 'text-ink-900',
          )}
        >
          {/* the fraction is a fixed LTR notation; the unit stays in the ambient
              direction outside the isolate */}
          <span className="ltr-num">
            {group(quota.used, locale)} / {group(quota.limit, locale)}
          </span>{' '}
          فيديو
        </span>
      </div>

      <Meter className="mt-3" value={filledPct} tone={spent ? 'warn' : 'brand'} />

      <p className="mt-3 text-body leading-relaxed text-ink-600">{quota.message}</p>

      <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Figure k="المتبقّي" v={group(quota.remaining, locale)} d="فيديو مصدر" />
        <Figure
          k="سقف المقاطع"
          v={group(quota.reelAllowance, locale)}
          d="إن اكتمل الشهر بالكامل"
        />
        <Figure k="تتجدّد في" v={fullDate(quota.periodEnd, locale)} d="بتوقيت القاهرة" />
      </dl>

      {quota.used === 0 ? (
        <div className="mt-4">
          <Empty
            icon="film"
            headline="لم يبدأ أي إنتاج هذا الشهر"
            body="الحصة كاملة. ألصق رابط فيديو من الاستوديو، أو دع اللوحة تلتقط أحدث فيديو من قناتك."
            action={{ label: 'افتح الاستوديو', href: '/studio' }}
            compact
          />
        </div>
      ) : null}
    </Card>
  );
}

function Figure({ k, v, d }: { k: string; v: ReactNode; d: string }): ReactElement {
  return (
    <div className="min-w-0">
      <dt className="eyebrow">{k}</dt>
      <dd>
        <p className="mt-2 truncate text-stat font-bold tabular-nums text-ink-900">{v}</p>
        <p className="mt-1 truncate text-xs text-ink-500">{d}</p>
      </dd>
    </div>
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

function UsageSkeleton(): ReactElement {
  return (
    <Loading label="استهلاك هذا الشهر">
      <Card>
        <SkelLine w={140} h={9} />
        <SkelBlock className="mt-4 h-[6px] w-full" />
        <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
          {[0, 1, 2].map((slot) => (
            <div key={slot} className="min-w-0">
              <SkelLine w={72} h={8} />
              <SkelBlock className="mt-2 h-[22px] w-[80%]" />
              <SkelLine w="60%" h={7} className="mt-2" />
            </div>
          ))}
        </div>
      </Card>
    </Loading>
  );
}

/* ── what is enforced, and what is only promised ─────────────────────────── */

function EnforcementNote(): ReactElement {
  return (
    <Callout icon="shield" tone="info" title="ما الذي تفرضه اللوحة فعلًا">
      <p>
        الحد المطبَّق هو عدد فيديوهات المصدر شهريًا، ويُفحص لحظة بدء التشغيل — قبل أن يصل الطلب إلى
        خادمك. أما «ثلاثة مقاطع لكل فيديو» فهي خطوة داخل مسار <span className="ltr">n8n</span> الذي
        يعمل على خادمك أنت، ويمكن تعديلها من هناك، لذلك تصفها الباقة ولا تفرضها اللوحة. المقاعد كذلك
        غير مفعّلة لأن الدعوات لم تُبنَ بعد.
      </p>
    </Callout>
  );
}

/* ── upgrading, honestly ─────────────────────────────────────────────────── */

function UpgradeCard({ planId }: { planId: ReturnType<typeof planFor>['id'] }): ReactElement {
  const { locale } = usePrefs();
  const next = nextPlanAfter(planId);

  return (
    <Card>
      <CardHead title={next ? `الترقية إلى ${next.nameAr}` : 'رفع الحد'} />

      <p className="max-w-prose text-body leading-relaxed text-ink-600">
        لا توجد بوابة دفع موصولة بهذه اللوحة، ولا يوجد اشتراك يُشترى من هنا. الترقية تتم بالتواصل
        معنا: تُضبط الباقة على المؤسسة، فتتغيّر الحصة في الحال ودون إعادة تركيب أي شيء.
      </p>

      {next ? (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-ink-150 bg-ink-50/60 p-4">
          <Icon name="coin" size={16} className="shrink-0 text-brand-600" />
          <p className="min-w-0 flex-1 text-body text-ink-700">
            {next.nameAr} ترفع الحد إلى{' '}
            <span className="font-mono text-mono-lg tabular-nums text-ink-900">
              {group(next.monthlySourceVideos, locale)}
            </span>{' '}
            فيديو مصدر شهريًا، أي{' '}
            <span className="font-mono text-mono-lg tabular-nums text-ink-900">
              {group(monthlyReelAllowance(next), locale)}
            </span>{' '}
            مقطعًا.
          </p>
          <span className="shrink-0 text-xs text-ink-500">{next.priceNoteAr}</span>
        </div>
      ) : (
        <p className="mt-4 text-body leading-relaxed text-ink-600">
          أنت على أعلى باقة معلنة. لرفع الحد أكثر من ذلك نتفق على رقم مخصّص للمؤسسة.
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <ButtonLink href="/contact" variant="solid" iconAfter="arrow-right">
          تواصل لترقية الباقة
        </ButtonLink>
        <a
          href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('ترقية باقة — UwUMat9')}`}
          className="ltr-num font-mono text-mono-lg text-ink-500 underline decoration-ink-300 underline-offset-4 transition-colors duration-150 ease-brand hover:text-ink-900"
        >
          {SUPPORT_EMAIL}
        </a>
      </div>
    </Card>
  );
}
