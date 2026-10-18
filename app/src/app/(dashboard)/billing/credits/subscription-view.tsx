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
import { prefetchUwuState } from '@/components/uwu/Uwu';
import { useMascot } from '@/components/uwu/useMascot';
import { PlanTable } from './plan-table';

const SUPPORT_EMAIL = 'Support@UwUMat9.com';

export function SubscriptionView({
  quota,
  failure,
}: {
  quota: QuotaVerdict | null;
  failure: string | null;
}): ReactElement {
  const { view } = useStudio();
  const { locale } = usePrefs();
  const isAr = locale === 'ar';
  const plan = planFor(view.data.settings.tier);
  const mascot = useMascot('subscription');

  const flashPaymentDone = () => {
    mascot.flash('payment_done', 4500);
  };

  return (
    <>
      <PageHeader
        title={isAr ? 'الاشتراك والاستهلاك' : 'Subscription & Usage'}
        lede={
          isAr
            ? 'باقتك الحالية، وما استهلكته منها هذا الشهر، والفرق بين الباقات.'
            : 'Your active plan, monthly source video quota usage, and tier comparison.'
        }
        actions={
          <ButtonLink href="/tools" variant="outline" icon="tool">
            {isAr ? 'تكاليف الأدوات' : 'Tool Costs'}
          </ButtonLink>
        }
      />

      <RevealBlock>
        <PlanCard planId={plan.id} onPreviewOffers={() => mascot.flash('offers', 4000)} />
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
        <UpgradeCard planId={plan.id} onIntent={flashPaymentDone} />
      </RevealBlock>
    </>
  );
}

/* ── the plan ────────────────────────────────────────────────────────────── */

function PlanCard({
  planId,
  onPreviewOffers,
}: {
  planId: ReturnType<typeof planFor>['id'];
  onPreviewOffers: () => void;
}): ReactElement {
  const { locale } = usePrefs();
  const isAr = locale === 'ar';
  const plan = planFor(planId);
  const planName = isAr ? plan.nameAr : plan.nameEn;
  const planTagline = isAr ? plan.taglineAr : plan.taglineEn;
  const planPriceNote = isAr ? plan.priceNoteAr : plan.priceNoteEn;

  return (
    <Card tone="ink">
      <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-3">
            <p className="eyebrow text-white/50">{isAr ? 'الباقة الحالية' : 'Current Plan'}</p>
            <span className="shrink-0 rounded-full border border-white/15 bg-ink-850 px-3 py-[4px] text-xs font-medium text-white/85">
              {planPriceNote}
            </span>
            <button
              type="button"
              onClick={onPreviewOffers}
              className="rounded-full border border-brand-500/40 bg-brand-500/15 px-3 py-[4px] font-mono text-mono-xs font-semibold text-brand-lift transition-colors hover:bg-brand-500/25"
            >
              {isAr ? 'عروض الترقية ✦' : 'Upgrade Offers ✦'}
            </button>
          </div>
          <h2 className="mt-2 text-hero font-semibold">{planName}</h2>
          <p className="mt-1.5 max-w-prose text-body leading-relaxed text-white/70">{planTagline}</p>

          <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
            <InkFigure
              k={isAr ? 'فيديو مصدر شهريًا' : 'Source Videos / Month'}
              v={group(plan.monthlySourceVideos, locale)}
              d={isAr ? 'الحد الذي تفرضه اللوحة' : 'Machine-enforced quota'}
            />
            <InkFigure
              k={isAr ? 'مقاطع شهريًا' : 'Reels / Month'}
              v={group(monthlyReelAllowance(plan), locale)}
              d={
                isAr
                  ? `${group(plan.reelsPerSourceVideo, locale)} من كل فيديو`
                  : `${group(plan.reelsPerSourceVideo, locale)} per source video`
              }
            />
            <InkFigure
              k={isAr ? 'المقاعد' : 'Seats'}
              v={group(plan.seats, locale)}
              d={isAr ? 'ضمن مساحة العمل' : 'Inside workspace'}
            />
          </dl>
        </div>
      </div>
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
  const isAr = locale === 'ar';
  const { stateOf, retry } = useStudio();

  if (stateOf('sources') === 'loading') return <UsageSkeleton />;

  if (quota === null) {
    return (
      <Card>
        <CardHead title={isAr ? 'استهلاك هذا الشهر' : 'This Month’s Usage'} />
        <ErrorState
          headline={isAr ? 'تعذّر قراءة استهلاك الشهر' : 'Could not load monthly usage'}
          cause={failure ?? (isAr ? 'لم يُرجِع الخادم سببًا.' : 'Server returned no details.')}
          onRetry={retry}
        />
      </Card>
    );
  }

  const spent = !quota.allowed;
  const filledPct = quota.limit === 0 ? 100 : Math.min(100, (quota.used / quota.limit) * 100);

  return (
    <Card>
      <CardHead title={isAr ? 'استهلاك هذا الشهر' : 'This Month’s Usage'} sub={currentMonth(locale)}>
        <StatusPill tone={spent ? 'warn' : 'ok'}>
          {spent
            ? isAr
              ? 'استُهلك الحد'
              : 'Limit Reached'
            : isAr
              ? 'ضمن الحد'
              : 'Within Quota'}
        </StatusPill>
      </CardHead>

      <div className="flex flex-wrap items-baseline gap-3">
        <span className="text-body text-ink-600">
          {isAr ? 'فيديوهات المصدر' : 'Source Videos'}
        </span>
        <span
          className={cn(
            'ms-auto font-mono text-mono-lg tabular-nums',
            spent ? 'text-warning-ink' : 'text-ink-900',
          )}
        >
          <span className="ltr-num">
            {group(quota.used, locale)} / {group(quota.limit, locale)}
          </span>{' '}
          {isAr ? 'فيديو' : 'videos'}
        </span>
      </div>

      <Meter className="mt-3" value={filledPct} tone={spent ? 'warn' : 'brand'} />

      <p className="mt-3 text-body leading-relaxed text-ink-600">{quota.message}</p>

      <dl className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Figure
          k={isAr ? 'المتبقّي' : 'Remaining'}
          v={group(quota.remaining, locale)}
          d={isAr ? 'فيديو مصدر' : 'source videos'}
        />
        <Figure
          k={isAr ? 'سقف المقاطع' : 'Reel Allowance'}
          v={group(quota.reelAllowance, locale)}
          d={isAr ? 'إن اكتمل الشهر بالكامل' : 'over the full month'}
        />
        <Figure
          k={isAr ? 'تتجدّد في' : 'Resets On'}
          v={fullDate(quota.periodEnd, locale)}
          d={isAr ? 'بتوقيت القاهرة' : 'Cairo Time'}
        />
      </dl>

      {quota.used === 0 ? (
        <div className="mt-4">
          <Empty
            icon="film"
            headline={isAr ? 'لم يبدأ أي إنتاج هذا الشهر' : 'No production jobs started this month'}
            body={
              isAr
                ? 'الحصة كاملة. ألصق رابط فيديو من الاستوديو، أو دع اللوحة تلتقط أحدث فيديو من قناتك.'
                : 'Your full quota is available. Paste a video URL in Studio or let the broker auto-capture your latest upload.'
            }
            action={{ label: isAr ? 'افتح الاستوديو' : 'Open Studio', href: '/studio' }}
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
  const { locale } = usePrefs();
  return (
    <Loading label={locale === 'ar' ? 'استهلاك هذا الشهر' : 'Monthly Usage'}>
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
  const { locale } = usePrefs();
  const isAr = locale === 'ar';

  return (
    <Callout
      icon="shield"
      tone="info"
      title={isAr ? 'ما الذي تفرضه اللوحة فعلًا' : 'What the Dashboard Actually Enforces'}
    >
      <p>
        {isAr ? (
          <>
            الحد المطبَّق هو عدد فيديوهات المصدر شهريًا، ويُفحص لحظة بدء التشغيل — قبل أن يصل الطلب إلى
            خادمك. أما «ثلاثة مقاطع لكل فيديو» فهي خطوة داخل مسار <span className="ltr">n8n</span> الذي
            يعمل على خادمك أنت، ويمكن تعديلها من هناك، لذلك تصفها الباقة ولا تفرضها اللوحة. المقاعد كذلك
            غير مفعّلة لأن الدعوات لم تُبنَ بعد.
          </>
        ) : (
          <>
            The machine-enforced limit is monthly source videos, checked at job admission before the
            request reaches your server. “Three reels per video” is configured inside the{' '}
            <span className="ltr">n8n</span> workflow running on your own server and can be modified
            there. Seat limits are advisory until team invitations are enabled.
          </>
        )}
      </p>
    </Callout>
  );
}

/* ── upgrading, honestly ─────────────────────────────────────────────────── */

function UpgradeCard({
  planId,
  onIntent,
}: {
  planId: ReturnType<typeof planFor>['id'];
  onIntent: () => void;
}): ReactElement {
  const { locale } = usePrefs();
  const isAr = locale === 'ar';
  const next = nextPlanAfter(planId);
  const nextName = next ? (isAr ? next.nameAr : next.nameEn) : null;
  const nextPriceNote = next ? (isAr ? next.priceNoteAr : next.priceNoteEn) : null;

  const handlePrefetch = () => {
    prefetchUwuState('payment_done', 256);
  };

  return (
    <Card>
      <CardHead
        title={
          nextName
            ? isAr
              ? `الترقية إلى ${nextName}`
              : `Upgrade to ${nextName}`
            : isAr
              ? 'رفع الحد'
              : 'Increase Quota'
        }
      />

      <p className="max-w-prose text-body leading-relaxed text-ink-600">
        {isAr
          ? 'لا توجد بوابة دفع موصولة بهذه اللوحة، ولا يوجد اشتراك يُشترى من هنا. الترقية تتم بالتواصل معنا: تُضبط الباقة على المؤسسة، فتتغيّر الحصة في الحال ودون إعادة تركيب أي شيء.'
          : 'Plan upgrades are provisioned directly on your organization workspace: contact our team and your monthly quota increases immediately without reinstalling any workflows.'}
      </p>

      {next && nextName ? (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-ink-150 bg-ink-50/60 p-4">
          <Icon name="coin" size={16} className="shrink-0 text-brand-600" />
          <p className="min-w-0 flex-1 text-body text-ink-700">
            {isAr ? (
              <>
                {nextName} ترفع الحد إلى{' '}
                <span className="font-mono text-mono-lg tabular-nums text-ink-900">
                  {group(next.monthlySourceVideos, locale)}
                </span>{' '}
                فيديو مصدر شهريًا، أي{' '}
                <span className="font-mono text-mono-lg tabular-nums text-ink-900">
                  {group(monthlyReelAllowance(next), locale)}
                </span>{' '}
                مقطعًا.
              </>
            ) : (
              <>
                {nextName} raises your allowance to{' '}
                <span className="font-mono text-mono-lg tabular-nums text-ink-900">
                  {group(next.monthlySourceVideos, locale)}
                </span>{' '}
                source videos/month (up to{' '}
                <span className="font-mono text-mono-lg tabular-nums text-ink-900">
                  {group(monthlyReelAllowance(next), locale)}
                </span>{' '}
                finished reels).
              </>
            )}
          </p>
          <span className="shrink-0 text-xs text-ink-500">{nextPriceNote}</span>
        </div>
      ) : (
        <p className="mt-4 text-body leading-relaxed text-ink-600">
          {isAr
            ? 'أنت على أعلى باقة معلنة. لرفع الحد أكثر من ذلك نتفق على رقم مخصّص للمؤسسة.'
            : 'You are on our highest standard tier. Contact us for custom enterprise volume.'}
        </p>
      )}

      <div
        className="mt-4 flex flex-wrap items-center gap-3"
        onPointerEnter={handlePrefetch}
        onFocus={handlePrefetch}
      >
        <ButtonLink
          href="https://uwumat9.com/contact"
          variant="solid"
          iconAfter="arrow-right"
        >
          {isAr ? 'تواصل لترقية الباقة' : 'Contact Us to Upgrade'}
        </ButtonLink>
        <button
          type="button"
          onClick={onIntent}
          className="rounded-in border border-ink-200 bg-white px-3.5 py-2 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50 hover:text-ink-900"
        >
          {isAr ? 'معاينة إتمام الدفع (payment_done)' : 'Preview Payment Complete (payment_done)'}
        </button>
        <a
          href={`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(isAr ? 'ترقية باقة — UwUMat9' : 'Plan Upgrade — UwUMat9')}`}
          className="ltr-num font-mono text-mono-lg text-ink-500 underline decoration-ink-300 underline-offset-4 transition-colors duration-150 ease-brand hover:text-ink-900"
        >
          {SUPPORT_EMAIL}
        </a>
      </div>
    </Card>
  );
}

