'use client';

import type { ReactNode } from 'react';

import { gaps, tally } from '@/lib/capability';
import { cn } from '@/lib/cn';
import { DUR, EASE, STAGGER } from '@/lib/motion';
import { useT } from '@/lib/prefs';
import { EXPECTED_SEC, RUN_KEY, type RunKind } from '@/lib/types';
import { RevealBlock, RevealGroup, RevealItem } from '@/components/motion/Reveal';
import { PageHeader } from '@/components/shell/PageHeader';
import { CapabilityBadge } from '@/components/ui/Capability';
import { Card, CardHead } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StateMachine } from './state-machine';

/**
 * The guide — the product explaining its own rules to the person who owns it.
 *
 * Everything on this page is either read straight out of the module that enforces
 * the rule (`TRANSITIONS`, `EXPECTED_SEC`, the capability registry, the motion
 * tokens) or names the exact symbol that does. That is the only way a page like
 * this stays true: a hand-written list of guarantees drifts the first time
 * somebody changes the code, and it drifts silently, because nothing tests prose.
 *
 * Nothing here is a control. There is no action to wire, and no button pretending
 * there is one.
 */

/* R1–R6, and the function that makes each one true. The mapping is asserted in
   the header comment of `lib/studio/derive.ts` — same six lines, same order. */
const RULES: readonly (readonly [string, string, string])[] = [
  ['R1', 'كل عطل بيطلع في «نظرة عامة» ومعاه طريق لإصلاحه', 'deriveAlerts'],
  ['R2', 'الاتصالات هي المرجع الوحيد لإمكانية النشر', 'deriveConnections · canPublishTo'],
  ['R3', 'نشرة واحدة بتحرّك المؤشر وجدول المنصات والهدف مع بعض', 'derivePublishing · deriveGoals'],
  ['R4', 'حالة n8n بتحدّد إذا الزرار الأساسي بيشتغل ولا بيصلّح', 'deriveAutomation'],
  ['R5', 'الفرص ناتج محرّك قواعد، مش قائمة مكتوبة', 'OPPORTUNITY_RULES'],
  ['R6', 'الحساب الجديد بيتوجّه، مش بيتعرض أصفار', 'heroStateFor'],
];

/**
 * `enforced` — the code refuses the violation.
 * `partial`  — the intent is real, the enforcement is not complete.
 * `external` — true of the product, but enforced in the n8n workflow rather than
 *              anywhere in this codebase.
 *
 * Every row was checked against the source named beside it. A row whose evidence
 * could not be found was demoted, not reworded.
 */
type RuleState = 'enforced' | 'partial' | 'external';

const FROZEN: readonly { rule: string; state: RuleState; evidence: string }[] = [
  {
    rule: 'مفيش نشر تلقائي — كل نشرة بيبدأها إنسان',
    state: 'enforced',
    evidence: 'مفيش مسار بينشر من نفسه، ومستوى «تلقائي بالكامل» مش منفّذ',
  },
  {
    rule: 'الانتقال بين حالات المقطع ذرّي',
    state: 'enforced',
    evidence: 'التحديث بيشترط الحالة الحالية في نفس العملية',
  },
  {
    rule: '«منشور» بتتكتب من n8n بس',
    state: 'enforced',
    evidence: 'مفيش سطر في الداشبورد بيكتب الحالة دي',
  },
  {
    rule: 'المصحّح بيرجّع لورا بس',
    state: 'enforced',
    evidence: 'مجدول ← معتمد فقط، عمره ما بيقدّم لـ«منشور»',
  },
  {
    rule: 'كل الميديا خاصة — روابط موقّعة ساعة واحدة',
    state: 'enforced',
    evidence: 'مدة التوقيع ٦٠ × ٦٠ ثانية، وبعدها الرابط بيموت',
  },
  {
    rule: 'كل سرّ مشفّر قبل ما يلمس Postgres',
    state: 'enforced',
    evidence: 'AES-256-GCM على أسرار المؤسسة وتوكنات المنصات',
  },
  {
    rule: 'مفيش نشر مزدوج لنفس (مقطع، منصة)',
    state: 'partial',
    evidence: 'الفحص بيسبق الكتابة، ومفيش قيد فريد في القاعدة بيمنع التسابق',
  },
  {
    rule: 'النشر لازم يعدّي على «معتمد»',
    state: 'partial',
    evidence: 'نافذة النشر بتسمح بالنشر من «مسوّدة» كذلك',
  },
  {
    rule: 'مدة المقطع ٩٥–١٢٠ ثانية',
    state: 'partial',
    evidence: 'مطلوبة في البرومبت، مش مفروضة بعد رد النموذج',
  },
  {
    rule: 'اللحظات مش متداخلة',
    state: 'partial',
    evidence: 'مفيش فحص تلاقي بعد ما النموذج يرجّع اللحظات',
  },
  {
    rule: '٣ مقاطع لكل فيديو مصدر',
    state: 'external',
    evidence: 'رقم مثبّت في workflow الـn8n، مش في الداشبورد',
  },
];

const STATE_ICON: Record<RuleState, 'lock' | 'alert' | 'info'> = {
  enforced: 'lock',
  partial: 'alert',
  external: 'info',
};

const STATE_CLASS: Record<RuleState, string> = {
  enforced: 'text-success-ink',
  partial: 'text-warning-ink',
  external: 'text-ink-500',
};

/* Read out of `lib/motion.ts` instead of transcribed, so the panel cannot claim a
   curve, a duration or a stagger the product stopped using. */
const CURVE = `cubic-bezier(${EASE.join(',')})`;
const DURATIONS = `${Object.values(DUR)
  .map((seconds) => Math.round(seconds * 1000))
  .join(' / ')}ms`;
const STAGGER_MS = `${Math.round(STAGGER * 1000)}ms`;

/** below a minute the answer is seconds — «٠ دقيقة» is not an answer */
function expectedLabel(seconds: number): ReactNode {
  const short = seconds < 60;
  return (
    <>
      <span className="ltr-num">{short ? seconds : Math.round(seconds / 60)}</span>
      {short ? ' ثانية' : ' دقيقة'}
    </>
  );
}

/** a labelled key/value line — the same rhythm the overview cards use */
function Row({ k, v, mono = false }: { k: string; v: ReactNode; mono?: boolean }) {
  return (
    <div className="rule-dotted flex items-baseline justify-between gap-4 py-[7px]">
      <dt className="shrink-0 text-xs text-ink-500">{k}</dt>
      <dd className={cn('min-w-0 truncate text-xs font-medium text-ink-900', mono && 'font-mono tabular-nums')}>{v}</dd>
    </div>
  );
}

export default function HelpPage(): JSX.Element {
  const counts = tally();
  const t = useT();
  const openGaps = gaps();

  return (
    <>
      <PageHeader
        title="الدليل"
        lede="القواعد اللي المنتج ماشي عليها، ومين بيقدر يعمل إيه، وإيه اللي لسه مش موصّل."
      />

      <RevealBlock>
        <Card>
          <CardHead title="آلة حالة المقطع" sub="ست حالات · تمن انتقالات" />
          <StateMachine />
        </Card>
      </RevealBlock>

      {/* 7 · 5 — the rules that keep the numbers agreeing, then the rules that
          keep the product safe */}
      <RevealGroup className="grid gap-4 lg:grid-cols-12">
        <RevealItem className="lg:col-span-7">
          <Card>
            <CardHead title="قواعد الترابط" sub="R1–R6" />
            <ul className="-mt-1 flex flex-col">
              {RULES.map(([id, text, where]) => (
                <li key={id} className="rule-dotted flex flex-col gap-1 py-[10px] sm:flex-row sm:items-start sm:gap-3">
                  <span className="ltr-num shrink-0 rounded-sm border border-ink-200 bg-ink-50 px-2 py-[2px] font-mono text-mono-sm font-semibold text-ink-700">
                    {id}
                  </span>
                  <span className="min-w-0 flex-1 text-body leading-relaxed text-ink-700">{text}</span>
                  <code className="ltr-num shrink-0 font-mono text-mono-sm text-ink-500">{where}</code>
                </li>
              ))}
            </ul>
            <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-ink-500">
              <Icon name="info" size={13} className="mt-[2px] shrink-0" />
              <span>
                الصفحة كلها بتقرا لقطة واحدة بتتحمّل مرة لكل طلب، وكل رقم عابر للحاويات بيتحسب في{' '}
                <code className="ltr-num font-mono">derive.ts</code>. مفيش كمبوننت بيعدّ حاجة بنفسه — وده السبب الوحيد
                إن الأرقام مستحيل تختلف.
              </span>
            </p>
          </Card>
        </RevealItem>

        <RevealItem className="lg:col-span-5">
          <Card>
            <CardHead title="القواعد المجمّدة" sub={`${FROZEN.length} قاعدة`} />
            <ul className="-mt-1 flex flex-col">
              {FROZEN.map(({ rule, state, evidence }) => (
                <li key={rule} className="rule-dotted flex items-start gap-2 py-[9px]">
                  <Icon name={STATE_ICON[state]} size={13} className={cn('mt-[3px] shrink-0', STATE_CLASS[state])} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-xs leading-relaxed text-ink-900">{rule}</span>
                    <span className={cn('mt-[2px] block text-xs leading-relaxed', STATE_CLASS[state])}>{evidence}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 flex items-start gap-2 text-xs leading-relaxed text-ink-500">
              <Icon name="lock" size={13} className="mt-[2px] shrink-0 text-success-ink" />
              <span>
                القفل = الكود بيرفض الخرق. التنبيه = النية موجودة والفرض ناقص. المعلومة = القاعدة متطبّقة في الـworkflow،
                مش هنا.
              </span>
            </p>
          </Card>
        </RevealItem>
      </RevealGroup>

      <RevealBlock>
        <Card>
          <CardHead
            title="سجل القدرات"
            sub={`${counts.live} شغّال · ${counts.partial} جزئي · ${counts.planned} مش متنفّذ`}
          />
          <p className="mb-4 max-w-prose text-body leading-relaxed text-ink-600">
            ملف واحد بيعلن، لكل ميزة، إذا كانت موصّلة فعلًا. الواجهة بتقرا منه بدل ما تفترض — فأي كنترول مربوط ببند «مش
            متنفّذ» بيرندر معطّل ومعاه السبب. النسيان بقى هو المستحيل، مش الشرح.
          </p>
          <ul className="flex flex-col gap-2">
            {openGaps.map(({ key, cap }) => (
              <li
                key={key}
                className="flex flex-col gap-2 rounded-lg border border-ink-150 bg-white p-3 sm:flex-row sm:items-start"
              >
                <code className="ltr-num shrink-0 font-mono text-mono-lg text-ink-500 sm:w-[230px]">{key}</code>
                <span className="min-w-0 flex-1 text-xs leading-relaxed text-ink-600">{cap.note}</span>
                <CapabilityBadge id={key} className="shrink-0" />
              </li>
            ))}
          </ul>
        </Card>
      </RevealBlock>

      {/* 5 · 7 — what the progress bar measures against, and what moves */}
      <RevealGroup className="grid gap-4 lg:grid-cols-12">
        <RevealItem className="lg:col-span-5">
          <Card>
            <CardHead title="المدد المتوقّعة" sub="اللي شريط التقدّم بيقيس عليه" />
            <dl className="-mt-1">
              {(Object.keys(EXPECTED_SEC) as RunKind[]).map((kind) => (
                <Row key={kind} k={t(RUN_KEY[kind])} v={expectedLabel(EXPECTED_SEC[kind])} mono />
              ))}
            </dl>
            <p className="mt-3 text-xs leading-relaxed text-ink-500">
              التقدّم زمني مقابل المتوقّع، مسقوف عند ٩٨٪ — عشان ميوصلش ١٠٠٪ وهو لسه شغّال. وبعد ما يعدّي المتوقّع، النص
              بيتغيّر لـ«بياخد وقت أطول من المعتاد»؛ الشريط عمره ما بيتجمّد.
            </p>
          </Card>
        </RevealItem>

        <RevealItem className="lg:col-span-7">
          <Card>
            <CardHead title="الحركة" sub="قيمة واحدة لكل قرار" />
            <dl className="-mt-1">
              <Row k="المنحنى" v={<span className="ltr-num">{CURVE}</span>} mono />
              <Row k="المدد" v={<span className="ltr-num">{DURATIONS}</span>} mono />
              <Row k="التتابع بين العناصر" v={<span className="ltr-num">{STAGGER_MS}</span>} mono />
              <Row k="دخول الأقسام" v="مرة واحدة — مفيش إعادة عند الرجوع لفوق" />
              <Row k="لو الدخول مشتغلش" v="مؤقّت بيكشف اللي على الشاشة، وكلاس CSS بيفكّ الإخفاء لو الجافاسكريبت مجاش" />
              <Row k="prefers-reduced-motion" v={<span className="ltr-num">0.001ms</span>} mono />
            </dl>
            <p className="mt-3 text-xs leading-relaxed text-ink-500">
              الأسكرول هو اللي بيحرّك الصفحة. الدخول مبني على مراقب تقاطع، ومعاه شبكتين أمان — لأن أي محتوى بيبدأ مخفي
              ممكن يفضل مخفي لو المراقب مبلّغش، والفشل ده صامت. مع تفضيل تقليل الحركة، كل انتقال CSS بيتحوّل لـ0.001ms
              والدخول بيفضل ظهور بدون إزاحة.
            </p>
          </Card>
        </RevealItem>
      </RevealGroup>
    </>
  );
}
