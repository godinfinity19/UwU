import type { IconName } from '@/components/ui/Icon';
import type { Tone } from '@/components/ui/Pill';
import type { StudioView } from '@/lib/studio/derive';
import type { ContentProfile } from '@/lib/types';

/**
 * The customer's plan.
 *
 * ## Why this replaces the rules engine
 *
 * The previous `OPPORTUNITY_RULES` fired only on conditions that require data to
 * already exist — three approved clips, a goal row, fourteen days of publishing
 * history. A workspace that has just been created matches none of them, so the
 * screen told the customer with the most to do that every rule was quiet and
 * nothing needed doing. The one person who needed a plan was handed a blank page.
 *
 * The second defect was quieter and worse: the customer's own answers were loaded
 * from the database, validated, rendered on the profile form — and read by nothing.
 * The whole derivation layer contained zero references to `profile`, so a stated
 * goal, audience, weekly cadence and monthly budget existed as decoration.
 *
 * So this module is not a rule engine with more rules. It is a **ladder**, and it
 * has two properties the engine could not have:
 *
 *  1. **It is never empty.** Every step exists for every workspace, at all times.
 *     What changes is each step's `state` — a workspace with nothing set up sees
 *     the setup path; one that publishes daily sees its setup steps as done and
 *     its growth steps as the live work.
 *  2. **It is theirs.** The steps read `profile`, so the reasons are observations
 *     about this customer — "you wrote 5 per week, the real rate is 1.5" — not
 *     restatements of a row count. A number the owner never chose is not a reason.
 *
 * Pure by construction: it takes the request-scoped snapshot and returns a value.
 * No I/O, no clock — every elapsed quantity it needs (days left on a goal, hours
 * left on a token) was already measured against the pinned instant in `derive.ts`.
 */

/* ── the shape ───────────────────────────────────────────────────────────── */

/** setup gets you a working machine · production gets you output · growth gets you scale */
export type PlanStage = 'setup' | 'production' | 'growth';

/**
 * `blocked` always names what blocks it. A step that says "not yet" without
 * saying why is the same dead end as a disabled button with no tooltip.
 */
export type PlanState = 'done' | 'ready' | 'blocked';

export type PlanStep = {
  /** stable across renders and across workspaces — it addresses the step, not a result */
  id: string;
  stage: PlanStage;
  title: string;
  /** one line, in the customer's own terms */
  reason: string;
  href: string;
  cta: string;
  state: PlanState;
  /** required whenever `state === 'blocked'`, null otherwise */
  blocker: string | null;
  needs: string[];
  /** how many unfinished steps this one stands in front of — the ordering key */
  unblocks: number;
};

/** one profile answer the plan was derived from, and whether it was ever given */
export type PlanFact = { label: string; value: string; filled: boolean };

export type CustomerPlan = {
  steps: PlanStep[];
  /** the first actionable step, or null when the whole ladder is done */
  next: PlanStep | null;
  doneCount: number;
  total: number;
  headline: string;
  basis: PlanFact[];
  /** false while the plan is still generic, because the customer has not described the project */
  personalised: boolean;
};

export const STAGE_TITLE: Record<PlanStage, string> = {
  setup: 'التأسيس',
  production: 'الإنتاج',
  growth: 'التوسّع',
};

export const STAGE_LEDE: Record<PlanStage, string> = {
  setup: 'ما يجعل الآلة قادرة على العمل أصلًا.',
  production: 'ما يحوّل الآلة إلى مقاطع منشورة.',
  growth: 'ما يقرّب الوتيرة والتكلفة من الأرقام التي كتبتها بنفسك.',
};

export const STAGE_ICON: Record<PlanStage, IconName> = {
  setup: 'link',
  production: 'film',
  growth: 'trending-up',
};

export const STATE_TONE: Record<PlanState, Tone> = {
  done: 'ok',
  ready: 'info',
  blocked: 'muted',
};

export const STATE_LABEL: Record<PlanState, string> = {
  done: 'منجز',
  ready: 'ابدأ الآن',
  blocked: 'موقوف',
};

export const STATE_ICON: Record<PlanState, IconName> = {
  done: 'check-circle',
  ready: 'play',
  blocked: 'lock',
};

/* ── the facts the steps read ────────────────────────────────────────────── */

/**
 * The pipeline cuts three clips out of every source video, and that number is
 * frozen in the n8n workflow — so it is what turns a stated weekly cadence into a
 * number of source videos the customer has to feed in.
 */
const CLIPS_PER_SOURCE = 3;

/** two weeks of stock is the smallest buffer that survives one bad week */
const COVER_WEEKS = 2;

type Facts = {
  profile: ContentProfile;
  described: boolean;
  statedPerWeek: number;
  actualPerWeek: number;
  cadenceGap: number;
  stock: number;
  weeksOfCover: number;
  connected: number;
  drafts: number;
  approved: number;
  totalClips: number;
  /** at least one clip has left `draft` — the human review step has happened once */
  reviewed: boolean;
  publishedClips: number;
  sources: number;
  processedSources: number;
  goalCount: number;
  goalLine: string;
  budgetUsd: number;
  ceilingUsd: number;
  spentUsd: number;
  expiring: { count: number; days: number } | null;
  n8nConnected: boolean;
  workflowInstalled: boolean;
};

const filled = (s: string): boolean => s.trim().length > 0;

function factsFrom(view: StudioView): Facts {
  const profile = view.data.profile;
  const statedPerWeek = Math.max(1, profile.cadencePerWeek);

  /* Distinct clips published per day for fourteen days — the same buckets the
     trend chart draws, so the plan and the chart cannot disagree. */
  const publishedInFortnight = view.kpiSeries.publishedClips.reduce((a, b) => a + b, 0);
  const actualPerWeek = Math.round((publishedInFortnight / 2) * 10) / 10;

  const stock = view.clips.counts.draft + view.clips.counts.approved + view.clips.counts.scheduled;

  /* Only the tokens that will NOT renew themselves. One that rotates on use is
     not the customer's problem and must not be put on their plan. */
  const manualExpiry = view.connections.health
    .filter((h) => h.urgent && !h.willAutoRenew && h.hoursLeft !== null)
    .map((h) => h.hoursLeft ?? 0);

  const behind = view.goals.find((g) => !g.ahead && g.daysLeft > 0);
  const lead = view.goals[0];

  return {
    profile,
    described: filled(profile.domain) && filled(profile.mainGoal) && filled(profile.audience),
    statedPerWeek,
    actualPerWeek,
    cadenceGap: Math.max(0, Math.round((statedPerWeek - actualPerWeek) * 10) / 10),
    stock,
    weeksOfCover: Math.floor(stock / statedPerWeek),
    connected: view.connections.connected.length,
    drafts: view.clips.counts.draft,
    approved: view.clips.counts.approved,
    totalClips: view.clips.total,
    reviewed: view.clips.total - view.clips.counts.draft > 0,
    publishedClips: view.publishing.publishedClips,
    sources: view.sources.all.length,
    processedSources: view.sources.done.length,
    goalCount: view.goals.length,
    goalLine: behind
      ? `أنت متأخّر عن الوتيرة: ${behind.achieved} من ${behind.expected} متوقّعة، ومتبقٍ ${behind.daysLeft} يوم.`
      : lead
        ? `الهدف القائم: ${lead.achieved} من ${lead.goal.target}، ومتبقٍ ${lead.daysLeft} يوم.`
        : '',
    budgetUsd: profile.monthlyBudgetUsd,
    ceilingUsd: Math.round(view.costs.ceilingUsd),
    spentUsd: Math.round(view.costs.actualUsd),
    expiring:
      manualExpiry.length > 0
        ? { count: manualExpiry.length, days: Math.max(0, Math.round(Math.min(...manualExpiry) / 24)) }
        : null,
    n8nConnected: view.data.n8n.connected,
    workflowInstalled: view.data.n8n.workflowInstalled,
  };
}

/* ── the ladder ──────────────────────────────────────────────────────────── */

type StepOutput = {
  title: string;
  reason: string;
  done: boolean;
  /** a precondition of this step alone — dependencies are derived, not written */
  blocker?: string;
};

type StepSpec = {
  id: string;
  stage: PlanStage;
  needs: string[];
  href: string;
  cta: string;
  build: (f: Facts) => StepOutput;
};

/**
 * Declared in the order the work actually happens. The rendered order is derived
 * from the dependency graph below, not from this array — but a reader of the
 * source should still be able to follow the path from an empty workspace to a
 * running one.
 */
const SPECS: StepSpec[] = [
  {
    id: 'plan-profile',
    stage: 'setup',
    needs: [],
    href: '/profile',
    cta: 'افتح ملف المحتوى',
    build: (f) => ({
      title: 'عرّف مشروعك في ملف المحتوى',
      reason: f.described
        ? `مجالك «${f.profile.domain}» وهدفك «${f.profile.mainGoal}»، وكل خطوة تحتها تُقاس على هذين السطرين.`
        : 'الخطة كلها تُبنى على مجالك وهدفك وجمهورك، ولا يوجد أي منها مكتوبًا حتى الآن — فتبقى النصائح عامة لا تخصّك.',
      done: f.described,
    }),
  },
  {
    id: 'plan-n8n',
    stage: 'setup',
    needs: [],
    href: '/connections',
    cta: 'افتح صفحة الاتصال',
    build: (f) => ({
      title: 'اربط n8n بلوحة التحكم',
      reason: f.n8nConnected
        ? 'محرّك الأتمتة متصل، وهو الذي ينفّذ كل تشغيل.'
        : 'لا يوجد محرّك أتمتة متصل، فلا سبيل لتحويل أي فيديو إلى مقاطع.',
      done: f.n8nConnected,
    }),
  },
  {
    id: 'plan-workflow',
    stage: 'setup',
    needs: ['plan-n8n'],
    href: '/connections',
    cta: 'ثبّت المسار',
    build: (f) => ({
      title: 'ثبّت مسار الإنتاج داخل n8n',
      reason: f.workflowInstalled
        ? 'مسار الإنتاج مثبّت: تنزيل، اختيار اللحظات، قصّ رأسي، ثم كتابة المقاطع كمسوّدات.'
        : 'الاتصال وحده لا يكفي؛ المسار هو ما يقصّ الفيديو الطويل إلى مقاطع رأسية.',
      done: f.workflowInstalled,
    }),
  },
  {
    id: 'plan-platform',
    stage: 'setup',
    needs: [],
    href: '/connections',
    cta: 'اربط منصة',
    build: (f) => ({
      title: 'اربط منصة نشر واحدة على الأقل',
      reason:
        f.connected > 0
          ? `عدد المنصات المتصلة: ${f.connected}، وهي وحدها ما يمكن النشر عليه.`
          : 'لا توجد منصة متصلة، فالمقاطع سوف تُنتَج ولا تجد مكانًا تُنشر فيه.',
      done: f.connected > 0,
    }),
  },
  {
    id: 'plan-source',
    stage: 'production',
    needs: ['plan-workflow'],
    href: '/studio',
    cta: 'افتح الاستديو',
    build: (f) => ({
      title: 'أضف أول فيديو مصدر',
      reason:
        f.sources > 0
          ? `عدد الفيديوهات المضافة: ${f.sources}، والمعالَج منها: ${f.processedSources}.`
          : 'لا يوجد فيديو طويل واحد في الاستديو، والإنتاج كله يبدأ من هنا.',
      done: f.sources > 0,
    }),
  },
  {
    id: 'plan-review',
    stage: 'production',
    needs: ['plan-source'],
    href: '/pipeline',
    cta: 'افتح خط الإنتاج',
    build: (f) => ({
      title: 'راجع المقاطع واعتمد ما يصلح للنشر',
      reason: f.reviewed
        ? `عدد المسوّدات المنتظرة قرارك الآن: ${f.drafts}.`
        : `عدد المسوّدات المنتظرة قرارك: ${f.drafts}. المراجعة البشرية هي القاعدة الأولى في هذا النظام: لا يُنشر شيء قبل موافقتك.`,
      done: f.reviewed,
      blocker: f.totalClips === 0 ? 'لم يُنتج المسار أي مقطع بعد؛ انتظر انتهاء التشغيل الأول.' : undefined,
    }),
  },
  {
    id: 'plan-publish',
    stage: 'production',
    needs: ['plan-platform', 'plan-review'],
    href: '/pipeline',
    cta: 'انشر مقطعًا',
    build: (f) => ({
      title: 'انشر أول مقطع',
      reason:
        f.publishedClips > 0
          ? `عدد المقاطع المنشورة حتى الآن: ${f.publishedClips}.`
          : `عدد المقاطع المعتمدة الجاهزة للنشر الآن: ${f.approved}. لا قيمة لمقطع يبقى داخل اللوحة.`,
      done: f.publishedClips > 0,
    }),
  },
  {
    id: 'plan-goal',
    stage: 'growth',
    needs: [],
    href: '/goals',
    cta: 'حدّد هدفًا',
    build: (f) => ({
      title: 'حوّل هدفك إلى رقم يُقاس',
      reason:
        f.goalCount > 0
          ? f.goalLine
          : filled(f.profile.mainGoal)
            ? `هدفك المكتوب «${f.profile.mainGoal}» بلا رقم تحته، فلا سبيل لمعرفة هل أنت متقدّم أم متأخّر.`
            : 'لا يوجد هدف رقمي لهذه الفترة، فلا سبيل لقياس التقدّم من الثبات.',
      done: f.goalCount > 0,
    }),
  },
  {
    id: 'plan-supply',
    stage: 'growth',
    needs: ['plan-workflow'],
    href: '/studio',
    cta: 'عالج فيديو جديدًا',
    build: (f) => {
      const need = Math.max(0, f.statedPerWeek * COVER_WEEKS - f.stock);
      return {
        title: 'وفّر مخزونًا يكفي وتيرتك',
        reason:
          need === 0
            ? `المخزون الجاهز ${f.stock} مقطع، ويغطي ${f.weeksOfCover} أسبوع من وتيرتك المكتوبة (${f.statedPerWeek} أسبوعيًا).`
            : `وتيرتك المكتوبة ${f.statedPerWeek} أسبوعيًا تستهلك المخزون الحالي (${f.stock} مقطع) قبل أسبوعين. عالج ${Math.ceil(need / CLIPS_PER_SOURCE)} فيديو مصدر إضافيًا.`,
        done: need === 0,
      };
    },
  },
  {
    id: 'plan-cadence',
    stage: 'growth',
    needs: ['plan-publish'],
    href: '/calendar',
    cta: 'افتح التقويم',
    build: (f) => ({
      title: `ارفع وتيرة النشر إلى ${f.statedPerWeek} أسبوعيًا`,
      reason:
        f.cadenceGap === 0
          ? `الوتيرة الفعلية ${f.actualPerWeek} أسبوعيًا، عند مستوى ما كتبته (${f.statedPerWeek}) أو فوقه.`
          : `كتبت في ملفك وتيرة ${f.statedPerWeek} أسبوعيًا، والفعلي خلال آخر أسبوعين ${f.actualPerWeek}. الفارق ${f.cadenceGap} مقطع كل أسبوع.`,
      done: f.cadenceGap === 0,
    }),
  },
  {
    id: 'plan-coverage',
    stage: 'growth',
    needs: ['plan-publish'],
    href: '/connections',
    cta: 'اربط منصة ثانية',
    build: (f) => ({
      title: 'وسّع النشر إلى منصة ثانية',
      reason:
        f.connected > 1
          ? `تنشر على ${f.connected} منصات، والمقطع الواحد يُقاس على كل واحدة منها على حدة.`
          : filled(f.profile.audience)
            ? `تنشر على منصة واحدة، وجمهورك «${f.profile.audience}» لا يجتمع كله في مكان واحد.`
            : 'تنشر على منصة واحدة، وهذا سقف واحد للوصول مهما زاد الإنتاج.',
      done: f.connected > 1,
    }),
  },
  {
    id: 'plan-budget',
    stage: 'growth',
    needs: [],
    href: '/tools',
    cta: 'راجع الأدوات',
    build: (f) => {
      if (f.budgetUsd === 0) {
        return {
          title: 'اكتب ميزانيتك الشهرية',
          reason: 'لا توجد ميزانية مكتوبة في ملفك، فلا يمكن الحكم على أي أداة بأنها فوق طاقتك أو تحتها.',
          done: false,
        };
      }
      const over = f.ceilingUsd > f.budgetUsd;
      return {
        title: 'اضبط تكلفة أدواتك على ميزانيتك',
        reason: over
          ? `سقف أدواتك الحالية ${f.ceilingUsd} دولار شهريًا، وميزانيتك المكتوبة ${f.budgetUsd} دولار. المصروف الفعلي حتى الآن ${f.spentUsd} دولار.`
          : `المصروف الفعلي ${f.spentUsd} دولار، والسقف ${f.ceilingUsd} دولار، وكلاهما داخل ميزانيتك المكتوبة (${f.budgetUsd} دولار).`,
        done: !over,
      };
    },
  },
  {
    id: 'plan-token',
    stage: 'growth',
    needs: ['plan-platform'],
    href: '/connections',
    cta: 'جدّد الصلاحية',
    build: (f) => ({
      title: 'جدّد الحسابات التي لا تتجدّد صلاحيتها تلقائيًا',
      reason: f.expiring
        ? `صلاحية ${f.expiring.count} حساب تنتهي ${f.expiring.days === 0 ? 'خلال أقل من يوم' : `خلال ${f.expiring.days} يوم`} ولا تتجدّد تلقائيًا، وانتهاؤها يوقف النشر بلا إنذار.`
        : 'لا يوجد حساب على وشك انتهاء الصلاحية.',
      /* «no account is expiring» is only true once an account exists — otherwise
         this would read as done on a workspace that has connected nothing. */
      done: f.connected > 0 && f.expiring === null,
    }),
  },
];

/* ── derivation ──────────────────────────────────────────────────────────── */

const DEPENDS_ON = 'يعتمد على';

/**
 * Every unfinished step that sits behind this one, directly or through another
 * step. Counting the transitive set is what makes the ordering mean "unblocks the
 * most" rather than "has the most immediate children".
 */
function unblockedBy(id: string, doneById: Map<string, boolean>): number {
  const reached = new Set<string>();
  const walk = (target: string): void => {
    for (const spec of SPECS) {
      if (reached.has(spec.id) || !spec.needs.includes(target)) continue;
      reached.add(spec.id);
      walk(spec.id);
    }
  };
  walk(id);
  return [...reached].filter((x) => doneById.get(x) === false).length;
}

const STATE_ORDER: Record<PlanState, number> = { ready: 0, blocked: 1, done: 2 };

export function derivePlan(view: StudioView): CustomerPlan {
  const facts = factsFrom(view);
  const built = SPECS.map((spec) => ({ spec, out: spec.build(facts) }));
  const doneById = new Map(built.map((b) => [b.spec.id, b.out.done]));
  const titleById = new Map(built.map((b) => [b.spec.id, b.out.title]));

  const steps: PlanStep[] = built.map(({ spec, out }) => {
    const missing = spec.needs.filter((n) => doneById.get(n) === false);
    const firstMissing = missing[0];
    /* A dependency outranks the step's own precondition: telling someone to wait
       for clips when they have not installed the workflow sends them to the wrong
       screen. */
    const blocker =
      firstMissing !== undefined ? `${DEPENDS_ON}: ${titleById.get(firstMissing) ?? firstMissing}` : (out.blocker ?? null);

    return {
      id: spec.id,
      stage: spec.stage,
      title: out.title,
      reason: out.reason,
      href: spec.href,
      cta: spec.cta,
      state: out.done ? 'done' : blocker !== null ? 'blocked' : 'ready',
      blocker: out.done ? null : blocker,
      needs: spec.needs,
      unblocks: unblockedBy(spec.id, doneById),
    };
  });

  /* Ordered by consequence: what can be started now, heaviest first. Declaration
     order only breaks ties, so the ladder re-sorts itself as work lands instead of
     staying in the order somebody typed it. */
  const order = new Map(steps.map((s, i) => [s.id, i]));
  const sorted = [...steps].sort(
    (a, b) =>
      STATE_ORDER[a.state] - STATE_ORDER[b.state] ||
      b.unblocks - a.unblocks ||
      (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0),
  );

  const doneCount = steps.filter((s) => s.state === 'done').length;

  return {
    steps: sorted,
    next: sorted.find((s) => s.state === 'ready') ?? null,
    doneCount,
    total: steps.length,
    headline: headlineFor(facts, doneCount, steps.length),
    basis: basisOf(facts),
    personalised: facts.described,
  };
}

function headlineFor(f: Facts, doneCount: number, total: number): string {
  if (!f.described) {
    return 'هذه خطة عامة حتى الآن: اكتب مجالك وهدفك وجمهورك في ملف المحتوى، وسوف تُعاد صياغة كل خطوة على وضعك أنت.';
  }
  if (doneCount === total) {
    return `كل خطوات الخطة منجزة: وتيرتك الفعلية ${f.actualPerWeek} أسبوعيًا مقابل ${f.statedPerWeek} مكتوبة، والمخزون يغطي ${f.weeksOfCover} أسبوع.`;
  }
  return `خطة مبنية على هدفك المكتوب «${f.profile.mainGoal}» ووتيرة ${f.statedPerWeek} أسبوعيًا. المنجز ${doneCount} من ${total}.`;
}

const NOT_WRITTEN = 'غير مكتوب';

/** the four profile answers the steps above actually read — nothing else is claimed */
function basisOf(f: Facts): PlanFact[] {
  return [
    { label: 'الهدف الرئيسي', value: f.profile.mainGoal || NOT_WRITTEN, filled: filled(f.profile.mainGoal) },
    { label: 'الجمهور', value: f.profile.audience || NOT_WRITTEN, filled: filled(f.profile.audience) },
    { label: 'الوتيرة المطلوبة', value: `${f.statedPerWeek} أسبوعيًا`, filled: true },
    {
      label: 'الميزانية الشهرية',
      value: f.budgetUsd > 0 ? `${f.budgetUsd} دولار` : NOT_WRITTEN,
      filled: f.budgetUsd > 0,
    },
  ];
}
