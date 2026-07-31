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
  ['R1', 'كل عطل يظهر في «نظرة عامة» ومعه طريق لإصلاحه', 'deriveAlerts'],
  ['R2', 'الاتصالات هي المرجع الوحيد لإمكانية النشر', 'deriveConnections · canPublishTo'],
  ['R3', 'نشرة واحدة تحرّك المؤشر وجدول المنصات والهدف معًا', 'derivePublishing · deriveGoals'],
  ['R4', 'حالة n8n تحدّد هل الزر الأساسي يشغّل أم يصلّح', 'deriveAutomation'],
  ['R5', 'الخطة سُلَّم ثابت تُشتق حالة كل خطوة فيه من بيانات المؤسسة', 'derivePlan'],
  ['R6', 'الحساب الجديد يُوجَّه، ولا تُعرض له أصفار', 'heroStateFor'],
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
    rule: 'لا نشر تلقائي — كل نشرة يبدأها إنسان',
    state: 'enforced',
    evidence: 'لا يوجد مسار ينشر من تلقاء نفسه، ومستوى «تلقائي بالكامل» غير منفّذ',
  },
  {
    rule: 'الانتقال بين حالات المقطع ذرّي',
    state: 'enforced',
    evidence: 'التحديث يشترط الحالة الحالية في العملية نفسها',
  },
  {
    rule: '«منشور» تُكتب من n8n فقط',
    state: 'enforced',
    evidence: 'لا يوجد سطر في لوحة التحكم يكتب هذه الحالة',
  },
  {
    rule: 'المصحّح يرجع إلى الخلف فقط',
    state: 'enforced',
    evidence: 'مجدول ← معتمد فقط، ولا يقدّم إلى «منشور» أبدًا',
  },
  {
    rule: 'كل الميديا خاصة — روابط موقّعة ساعة واحدة',
    state: 'enforced',
    evidence: 'مدة التوقيع ٦٠ × ٦٠ ثانية، وبعدها يموت الرابط',
  },
  {
    rule: 'كل سرّ مشفّر قبل أن يلمس Postgres',
    state: 'enforced',
    evidence: 'AES-256-GCM على أسرار المؤسسة وتوكنات المنصات',
  },
  {
    rule: 'لا نشر مزدوج للثنائية نفسها (مقطع، منصة)',
    state: 'partial',
    evidence: 'الفحص يسبق الكتابة، ولا يوجد قيد فريد في القاعدة يمنع التسابق',
  },
  {
    rule: 'النشر يجب أن يمر على «معتمد»',
    state: 'partial',
    evidence: 'نافذة النشر تسمح بالنشر من «مسوّدة» كذلك',
  },
  {
    rule: 'مدة المقطع ٩٥–١٢٠ ثانية',
    state: 'partial',
    evidence: 'مطلوبة في البرومبت، غير مفروضة بعد رد النموذج',
  },
  {
    rule: 'اللحظات غير متداخلة',
    state: 'partial',
    evidence: 'لا يوجد فحص تقاطع بعد أن يعيد النموذج اللحظات',
  },
  {
    rule: '٣ مقاطع لكل فيديو مصدر',
    state: 'external',
    evidence: 'رقم مثبّت في workflow الـn8n، لا في لوحة التحكم',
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
        lede="القواعد التي يسير عليها المنتج، وصلاحيات كل دور، وما الذي لم يوصَل بعد."
      />

      <RevealBlock>
        <Card>
          <CardHead title="آلة حالة المقطع" sub="ست حالات · ثمانية انتقالات" />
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
                الصفحة كلها تقرأ لقطة واحدة تُحمَّل مرة لكل طلب، وكل رقم عابر للحاويات يُحسب في{' '}
                <code className="ltr-num font-mono">derive.ts</code>. لا يوجد مكوّن يعدّ شيئًا بنفسه — وهذا هو السبب
                الوحيد في أن الأرقام يستحيل أن تختلف.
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
                القفل = الكود يرفض الخرق. التنبيه = النية موجودة والفرض ناقص. المعلومة = القاعدة مطبّقة في الـworkflow،
                لا هنا.
              </span>
            </p>
          </Card>
        </RevealItem>
      </RevealGroup>

      <RevealBlock>
        <Card>
          <CardHead
            title="سجل القدرات"
            sub={`${counts.live} يعمل · ${counts.partial} جزئي · ${counts.planned} غير منفّذ`}
          />
          <p className="mb-4 max-w-prose text-body leading-relaxed text-ink-600">
            ملف واحد يعلن، لكل ميزة، ما إذا كانت موصولة فعلًا. الواجهة تقرأ منه بدل أن تفترض — فأي عنصر تحكم مربوط ببند
            «غير منفّذ» يظهر معطّلًا ومعه السبب. أصبح النسيان هو المستحيل، لا الشرح.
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
            <CardHead title="المدد المتوقّعة" sub="ما يقيس عليه شريط التقدّم" />
            <dl className="-mt-1">
              {(Object.keys(EXPECTED_SEC) as RunKind[]).map((kind) => (
                <Row key={kind} k={t(RUN_KEY[kind])} v={expectedLabel(EXPECTED_SEC[kind])} mono />
              ))}
            </dl>
            <p className="mt-3 text-xs leading-relaxed text-ink-500">
              التقدّم زمني مقابل المتوقّع، مسقوف عند ٩٨٪ — حتى لا يصل إلى ١٠٠٪ وهو ما يزال يعمل. وبعد تجاوز المتوقّع،
              يتغيّر النص إلى «يستغرق وقتًا أطول من المعتاد»؛ والشريط لا يتجمّد أبدًا.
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
              <Row k="دخول الأقسام" v="مرة واحدة — لا إعادة عند العودة إلى الأعلى" />
              <Row k="إذا لم يعمل الدخول" v="مؤقّت يكشف ما على الشاشة، وكلاس CSS يفك الإخفاء إذا لم تصل الجافاسكريبت" />
              <Row k="prefers-reduced-motion" v={<span className="ltr-num">0.001ms</span>} mono />
            </dl>
            <p className="mt-3 text-xs leading-relaxed text-ink-500">
              التمرير هو الذي يحرّك الصفحة. الدخول مبني على مراقب تقاطع، ومعه شبكتا أمان — لأن أي محتوى يبدأ مخفيًا
              قد يبقى مخفيًا إذا لم يبلّغ المراقب، وهذا الفشل صامت. مع تفضيل تقليل الحركة، يتحوّل كل انتقال CSS إلى
              0.001ms ويبقى الدخول ظهورًا دون إزاحة.
            </p>
          </Card>
        </RevealItem>
      </RevealGroup>
    </>
  );
}
