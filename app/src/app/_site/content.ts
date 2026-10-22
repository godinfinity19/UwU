/**
 * Every string on the public site, in one file — bilingual (`en` default + `ar`).
 *
 * Whether an engine or a broker surface is built is NOT decided here. It is read
 * from `lib/engines/registry` (ADR-058): copy says what a thing does or will do,
 * the registry says whether it exists, and any sentence that has to name engines
 * is composed from the registry below rather than typed.
 */

import {
  ENGINE_ORDER,
  ENGINE_REGISTRY,
  enginesIn,
  isEngineId,
  stateOf,
  tally,
  type BrokerItemId,
  type BuildState,
  type EngineId,
  type SurfaceId,
} from '@/lib/engines/registry';
import { translatorFor, type Locale } from '@/lib/i18n';
import { PLANS, PLAN_ORDER, monthlyReelAllowance } from '@/lib/plans/catalog';
import type { IconName } from '@/components/ui/Icon';

export const siteNumEn = new Intl.NumberFormat('en-US');
export const siteNumAr = new Intl.NumberFormat('ar-EG', { numberingSystem: 'arab' });
export const siteNum = siteNumEn;

/* ── built-or-soon in prose ─────────────────────────────────────────────────
   Every sentence on this page that names engines is built from the registry.
   When Make ships, flipping its entry rewrites each of them in the same commit;
   none of them can go on claiming an engine the code does not have. */

/** The badge word itself, from the one table the badge reads. */
const SOON_EN = translatorFor('en')('cap.soon');
const SOON_AR = translatorFor('ar')('cap.soon');

/**
 * "A", "A and B", "A, B and C" (Arabic: "A وB وC"). Hand-rolled on purpose:
 * `Intl.ListFormat` reads ICU data that differs between Node, workerd and the
 * browser, and a difference here would be a hydration mismatch on every load.
 */
export function joinNames(names: readonly string[], locale: Locale): string {
  if (locale === 'ar') return names.join(' و');
  if (names.length <= 2) return names.join(' and ');
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`;
}

/** Engine brand names in one state, in registry order. */
export function engineNamesIn(state: BuildState): string[] {
  return enginesIn(state).map((engine) => engine.name);
}

function reach(built: readonly string[], soon: readonly string[], locale: Locale): string {
  const now = joinNames(built, locale);
  const next = joinNames(soon, locale);
  if (locale === 'ar') {
    if (soon.length === 0) return now;
    if (built.length === 0) return `${next} قريبًا`;
    return `${now} اليوم، و${next} قريبًا`;
  }
  if (soon.length === 0) return now;
  if (built.length === 0) return `${next}, soon`;
  return `${now} today, with ${next} soon`;
}

/** "n8n today, with Make, Zapier and Albato soon" — or a plain list once all are built. */
export function engineReach(locale: Locale): string {
  return reach(engineNamesIn('built'), engineNamesIn('soon'), locale);
}

/** "1 live · 3 soon" for any set of registry ids. */
function tallyLine(ids: readonly BrokerItemId[], locale: Locale): string {
  const { built, soon } = tally(ids);
  if (locale === 'ar') {
    const live = `${siteNumAr.format(built)} يعمل`;
    return soon ? `${live} · ${siteNumAr.format(soon)} ${SOON_AR}` : live;
  }
  const live = `${siteNumEn.format(built)} live`;
  return soon ? `${live} · ${siteNumEn.format(soon)} soon` : live;
}

/* ── names ──────────────────────────────────────────────────────────────────
   An engine's name is a brand and lives in the registry. A surface's name is
   copy, so it lives here in both languages. */

const SURFACE_NAMES: Record<SurfaceId, string> = {
  managedServers: 'Managed n8n server',
  storage: 'Cloudflare R2',
  cloudSlots: 'AWS · Google Cloud · Azure',
  webhookApi: 'Webhooks & API',
  aiBuilder: 'AI workflow builder',
  selfHealing: 'Self-healing runs',
};

const SURFACE_NAMES_AR: Record<SurfaceId, string> = {
  managedServers: 'سيرفر n8n مُدار',
  storage: 'Cloudflare R2',
  cloudSlots: 'AWS · Google Cloud · Azure',
  webhookApi: 'Webhooks وواجهة API',
  aiBuilder: 'باني المسارات بالذكاء الاصطناعي',
  selfHealing: 'التعافي الذاتي',
};

function namer(surfaces: Record<SurfaceId, string>): (id: BrokerItemId) => string {
  return (id) => (isEngineId(id) ? ENGINE_REGISTRY[id].name : surfaces[id]);
}

const BROKER_NAME = namer(SURFACE_NAMES);
const BROKER_NAME_AR = namer(SURFACE_NAMES_AR);

export type PlatformMark = {
  key: 'youtube' | 'facebook' | 'instagram' | 'tiktok' | 'snapchat';
  label: string;
  color: string;
  deep: string;
  ink?: boolean;
};

export type Rotator =
  | { label: string; color: string }
  | { label: string; gradient: string }
  | { label: string; chip: { bg: string; fg: string } };

export type SlideScene =
  | 'broker-matrix'
  | 'neural-cognition'
  | 'idea-to-dag'
  | 'cloud-vault'
  | 'omni-dispatch'
  | 'self-healing';

export type Slide = {
  scene: SlideScene;
  src: string;
  badge: string;
  metric: string;
  title: string;
  subtitle: string;
  accent: string;
  secondary: string;
  href: string;
};

export type WorkflowStageKey =
  | 'brainstorm'
  | 'workflow'
  | 'cognition'
  | 'mesh'
  | 'autonomous';

export type WorkflowStage = {
  key: WorkflowStageKey;
  label: string;
  tag: string;
  color: string;
  deep: string;
  copy: string;
  /** the registry item the whole stage stands on; the stage is Soon while it is */
  gate?: BrokerItemId;
  /** the registry items the stage runs on, each shown with its own state */
  parts?: readonly BrokerItemId[];
};

/** A stage is live unless the registry item it stands on is still coming. */
export function stageIsLive(stage: WorkflowStage): boolean {
  return !stage.gate || stateOf(stage.gate) === 'built';
}

/** "3 of 5 stages live · 2 soon" */
function stageTallyLine(stages: readonly WorkflowStage[], locale: Locale): string {
  const live = stages.filter(stageIsLive).length;
  const soon = stages.length - live;
  if (locale === 'ar') {
    const head = `${siteNumAr.format(live)} من ${siteNumAr.format(stages.length)} مراحل تعمل`;
    return soon ? `${head} · ${siteNumAr.format(soon)} ${SOON_AR}` : head;
  }
  const head = `${siteNumEn.format(live)} of ${siteNumEn.format(stages.length)} stages live`;
  return soon ? `${head} · ${siteNumEn.format(soon)} soon` : head;
}

export const PLATFORMS: { label: string; series: 1 | 2 | 3 | 4 | 5 }[] = [
  { label: 'YouTube', series: 1 },
  { label: 'TikTok', series: 2 },
  { label: 'Instagram', series: 3 },
  { label: 'Facebook', series: 4 },
  { label: 'Snapchat', series: 5 },
];

export const PLATFORMS_AR: { label: string; series: 1 | 2 | 3 | 4 | 5 }[] = [
  { label: 'يوتيوب', series: 1 },
  { label: 'تيك توك', series: 2 },
  { label: 'إنستجرام', series: 3 },
  { label: 'فيسبوك', series: 4 },
  { label: 'سناب شات', series: 5 },
];

export const PLATFORM_MARKS: PlatformMark[] = [
  { key: 'facebook', label: 'Facebook', color: '#3B86FF', deep: '#0A3F99' },
  { key: 'youtube', label: 'YouTube', color: '#FF3B30', deep: '#8E0F0B' },
  { key: 'instagram', label: 'Instagram', color: '#E1467F', deep: '#5B2AB8' },
  { key: 'tiktok', label: 'TikTok', color: '#F5305F', deep: '#141418' },
  { key: 'snapchat', label: 'Snapchat', color: '#FFE73A', deep: '#C9A400', ink: true },
];

export const PLATFORM_MARKS_AR: PlatformMark[] = [
  { key: 'facebook', label: 'فيسبوك', color: '#3B86FF', deep: '#0A3F99' },
  { key: 'youtube', label: 'يوتيوب', color: '#FF3B30', deep: '#8E0F0B' },
  { key: 'instagram', label: 'إنستجرام', color: '#E1467F', deep: '#5B2AB8' },
  { key: 'tiktok', label: 'تيك توك', color: '#F5305F', deep: '#141418' },
  { key: 'snapchat', label: 'سناب شات', color: '#FFE73A', deep: '#C9A400', ink: true },
];

export const HERO = {
  title: 'One Automation Broker,',
  description: `UwUMat9 is the automation broker that turns an idea, a business process or a content pipeline into a workflow that runs by itself — on ${engineReach('en')} — managed from one command center.`,
  placeholder: 'Describe any workflow idea, webhook, or system you want to automate...',
  cta: 'Start Automating',
  micro: '',
  invalid: '',
  scenariosLabel: 'SCENARIOS:',
  runsOn: 'Runs on',
  startFree: 'Start free →',
} as const;

export const HERO_AR = {
  title: 'سمسار أتمتة واحد،',
  description: `UwUMat9 هو سمسار الأتمتة الذي يحوّل فكرة أو عملية عمل أو خط إنتاج محتوى إلى مسار يعمل وحده — على ${engineReach('ar')} — وتديره من مركز قيادة واحد.`,
  placeholder: 'اكتب أي فكرة أتمتة، أو رابط نظام، أو عملية تريد تشغيلها تلقائيًا...',
  cta: 'ابدأ الأتمتة',
  micro: '',
  invalid: '',
  scenariosLabel: 'سيناريوهات:',
  runsOn: 'يعمل على',
  startFree: 'ابدأ مجانًا ←',
} as const;

export const HEADLINE_ROTATE: Rotator[] = [
  {
    label: 'Any Idea You Imagine',
    gradient: 'linear-gradient(90deg, #D9542B 0%, #FF7A45 50%, #E5A83B 100%)',
  },
  {
    label: 'Autonomous AI Cognition',
    gradient: 'linear-gradient(90deg, #7C3AED 0%, #C026D3 52%, #F43F5E 100%)',
  },
  {
    label: 'Infinite Workflow Depth',
    gradient: 'linear-gradient(90deg, #2563EB 0%, #0EA5E9 52%, #10B981 100%)',
  },
  {
    label: `Built on ${joinNames(engineNamesIn('built'), 'en')}`,
    gradient: 'linear-gradient(90deg, #0D9488 0%, #2563EB 52%, #7C3AED 100%)',
  },
  {
    label: 'Zero-Touch Execution',
    gradient: 'linear-gradient(90deg, #18171A 0%, #D9542B 55%, #FF8A5C 100%)',
  },
];

export const HEADLINE_ROTATE_AR: Rotator[] = [
  {
    label: 'يؤتمت أي فكرة تتخيلها',
    gradient: 'linear-gradient(90deg, #D9542B 0%, #FF7A45 50%, #E5A83B 100%)',
  },
  {
    label: 'بذكاء إدراكي مستقل',
    gradient: 'linear-gradient(90deg, #7C3AED 0%, #C026D3 52%, #F43F5E 100%)',
  },
  {
    label: 'لتدفقات بلا حدود',
    gradient: 'linear-gradient(90deg, #2563EB 0%, #0EA5E9 52%, #10B981 100%)',
  },
  {
    label: `مبني على ${joinNames(engineNamesIn('built'), 'ar')}`,
    gradient: 'linear-gradient(90deg, #0D9488 0%, #2563EB 52%, #7C3AED 100%)',
  },
  {
    label: 'بتنفيذ ذاتي كامل',
    gradient: 'linear-gradient(90deg, #18171A 0%, #D9542B 55%, #FF8A5C 100%)',
  },
];

/** A slide's metric chip — or the badge word, while what the slide shows is still coming. */
function gated(id: BrokerItemId, metric: string, locale: Locale): string {
  if (stateOf(id) === 'built') return metric;
  return locale === 'ar' ? SOON_AR : SOON_EN;
}

export const SLIDES: Slide[] = [
  {
    scene: 'broker-matrix',
    src: '/site/broker-core.jpg',
    badge: 'BROKER CORE',
    metric: tallyLine(ENGINE_ORDER, 'en'),
    title: 'Automation Engine Broker',
    subtitle: 'One dashboard over your automation engine',
    accent: '#FF7A45',
    secondary: '#D9542B',
    href: '#broker',
  },
  {
    scene: 'neural-cognition',
    src: '/site/cognitive-ai.jpg',
    badge: 'COGNITIVE AI',
    metric: gated('aiBuilder', 'Autonomous Agents', 'en'),
    title: 'Human-Grade AI Reasoning',
    subtitle: 'Context-aware agents that plan, decide, and adapt in real time',
    accent: '#A855F7',
    secondary: '#6366F1',
    href: '#how',
  },
  {
    scene: 'idea-to-dag',
    src: '/site/workflow-dag.jpg',
    badge: 'INTENT → DAG',
    metric: gated('aiBuilder', 'Zero-Code Blueprint', 'en'),
    title: 'Automate Any Idea Instantly',
    subtitle: 'Turn a raw concept or a webhook into a multi-branch workflow',
    accent: '#38BDF8',
    secondary: '#2563EB',
    href: '#how',
  },
  {
    scene: 'cloud-vault',
    src: '/site/cloud-vault.jpg',
    badge: 'TOKEN VAULT',
    metric: 'AES-256-GCM',
    title: 'Encrypted Token Vault',
    subtitle: 'Every OAuth token sealed with AES-256-GCM, per workspace',
    accent: '#2DD4BF',
    secondary: '#0D9488',
    href: '#broker',
  },
  {
    scene: 'omni-dispatch',
    src: '/site/omni-dispatch.jpg',
    badge: 'OMNI-CHANNEL OS',
    metric: '5 Networks Live',
    title: 'Autonomous Studio & Dispatch',
    subtitle: 'AI clipping, native copy, and peak-velocity social publishing',
    accent: '#F43F5E',
    secondary: '#E11D48',
    href: '#what',
  },
  {
    scene: 'self-healing',
    src: '/site/self-healing.jpg',
    badge: 'TELEMETRY GUARD',
    metric: gated('selfHealing', 'Retries & named causes', 'en'),
    title: 'Self-Healing Fault Isolation',
    subtitle: 'Root-cause diagnostics and automatic retries',
    accent: '#FBBF24',
    secondary: '#D97706',
    href: '#what',
  },
];

export const SLIDES_AR: Slide[] = [
  {
    scene: 'broker-matrix',
    src: '/site/broker-core.jpg',
    badge: 'نواة السمسار',
    metric: tallyLine(ENGINE_ORDER, 'ar'),
    title: 'سمسار محركات الأتمتة',
    subtitle: 'لوحة واحدة فوق محرك الأتمتة الخاص بك',
    accent: '#FF7A45',
    secondary: '#D9542B',
    href: '#broker',
  },
  {
    scene: 'neural-cognition',
    src: '/site/cognitive-ai.jpg',
    badge: 'ذكاء إدراكي',
    metric: gated('aiBuilder', 'وكلاء مستقلون', 'ar'),
    title: 'تفكير وقرار بمستوى بشري',
    subtitle: 'وكلاء ذكاء اصطناعي يحللون السياق ويتخذون القرار لحظيًا',
    accent: '#A855F7',
    secondary: '#6366F1',
    href: '#how',
  },
  {
    scene: 'idea-to-dag',
    src: '/site/workflow-dag.jpg',
    badge: 'من الفكرة للتنفيذ',
    metric: gated('aiBuilder', 'مخطط هندسي فوري', 'ar'),
    title: 'أتمت أي فكرة تخطر ببالك',
    subtitle: 'حوّل فكرة أو Webhook إلى مسار أتمتة متعدد الفروع',
    accent: '#38BDF8',
    secondary: '#2563EB',
    href: '#how',
  },
  {
    scene: 'cloud-vault',
    src: '/site/cloud-vault.jpg',
    badge: 'خزنة المفاتيح',
    metric: 'AES-256-GCM',
    title: 'خزنة مفاتيح مشفّرة',
    subtitle: 'كل مفتاح OAuth مختوم بـAES-256-GCM لكل مساحة عمل',
    accent: '#2DD4BF',
    secondary: '#0D9488',
    href: '#broker',
  },
  {
    scene: 'omni-dispatch',
    src: '/site/omni-dispatch.jpg',
    badge: 'استوديو ونشر ذكي',
    metric: '٥ منصات متزامنة',
    title: 'إنتاج ونشر ذاتي متزامن',
    subtitle: 'قص ذكي، صياغة سياقية، وجدولة في ذروة تفاعل الجمهور',
    accent: '#F43F5E',
    secondary: '#E11D48',
    href: '#what',
  },
  {
    scene: 'self-healing',
    src: '/site/self-healing.jpg',
    badge: 'حارس الاعتمادية',
    metric: gated('selfHealing', 'إعادة محاولة وسبب واضح', 'ar'),
    title: 'عزل الأعطال والتعافي الذاتي',
    subtitle: 'تشخيص سبب الخطأ وإعادة المحاولة تلقائيًا',
    accent: '#FBBF24',
    secondary: '#D97706',
    href: '#what',
  },
];

export const NAV_LINKS = [
  { href: '/#how', label: 'How It Works' },
  { href: '/#broker', label: 'Automation Broker' },
  { href: '/#what', label: 'Capabilities' },
  { href: '/#price', label: 'Pricing' },
  { href: '/features', label: 'Architecture' },
  { href: '/about', label: 'About' },
];

export const NAV_LINKS_AR = [
  { href: '/#how', label: 'كيف يعمل' },
  { href: '/#broker', label: 'سمسار الأتمتة' },
  { href: '/#what', label: 'القدرات' },
  { href: '/#price', label: 'الباقات' },
  { href: '/features', label: 'المعمارية' },
  { href: '/about', label: 'عن الشركة' },
];

/* The engine and storage counts are derived: `value` is what is built today and
   the note names the rest as coming — both read from the registry. */
const STORAGE_IDS = ['storage', 'cloudSlots'] as const satisfies readonly BrokerItemId[];

function storageReach(locale: Locale): string {
  const names = locale === 'ar' ? BROKER_NAME_AR : BROKER_NAME;
  const pick = (state: BuildState) => STORAGE_IDS.filter((id) => stateOf(id) === state).map(names);
  return reach(pick('built'), pick('soon'), locale);
}

export const FACTS: { label: string; value: number; suffix?: string; note: string }[] = [
  { label: 'Cognitive workflow stages', value: 5, note: 'Intent · DAG Routing · AI Cognition · Cloud Mesh · Execution' },
  { label: 'Automation engines live', value: tally(ENGINE_ORDER).built, note: engineReach('en') },
  { label: 'Cloud storage live', value: tally(STORAGE_IDS).built, note: storageReach('en') },
  { label: 'Human step required', value: 1, note: 'Approve & command — everything else runs autonomously' },
];

export const FACTS_AR: { label: string; value: number; suffix?: string; note: string }[] = [
  { label: 'مراحل هندسية للأتمتة', value: 5, note: 'تفكيك الفكرة · توجيه المسارات · ذكاء إدراكي · ربط سحابي · تنفيذ' },
  { label: 'محركات أتمتة تعمل', value: tally(ENGINE_ORDER).built, note: engineReach('ar') },
  { label: 'تخزين سحابي يعمل', value: tally(STORAGE_IDS).built, note: storageReach('ar') },
  { label: 'خطوات تقع عليك', value: 1, note: 'التوجيه والاعتماد — والباقي يعمل تلقائيًا' },
];

/* `gate` and `parts` are registry ids, so each stage shows the state of what it
   stands on instead of claiming it. The copy says what a stage does; while its
   gate is Soon, that is what it will do. */
export const WORKFLOW_STAGES: WorkflowStage[] = [
  {
    key: 'brainstorm',
    label: 'Cognitive Brainstorming',
    tag: 'STAGE 01 · INTENT PARSING',
    color: '#D9542B',
    deep: '#7A240E',
    copy: 'Decomposes raw human ideas, natural-language prompts, or incoming webhooks into a structured architectural blueprint with clear parameters and branching logic.',
    gate: 'aiBuilder',
  },
  {
    key: 'workflow',
    label: 'Workflow Engine',
    tag: 'STAGE 02 · BROKER ROUTING',
    color: '#2563EB',
    deep: '#0F296B',
    copy: 'Runs each workflow on your automation engine through its official API, so nobody wires nodes by hand.',
    parts: ENGINE_ORDER,
  },
  {
    key: 'cognition',
    label: 'Human-Grade AI Cognition',
    tag: 'STAGE 03 · NEURAL AGENTS',
    color: '#8B5CF6',
    deep: '#3B1A78',
    copy: 'AI reads the source and your rules, then drafts the result — the moments worth clipping and a caption for each platform. Nothing leaves without your approval.',
  },
  {
    key: 'mesh',
    label: 'Vault & Cloud Storage',
    tag: 'STAGE 04 · DATA FABRIC',
    color: '#0D9488',
    deep: '#084C46',
    copy: 'Keeps every connected account’s token in an AES-256-GCM vault and every file in cloud storage, so a workflow acts for you without ever seeing a password.',
    parts: ['storage', 'cloudSlots', 'webhookApi'],
  },
  {
    key: 'autonomous',
    label: 'Self-Healing Execution',
    tag: 'STAGE 05 · TELEMETRY',
    color: '#E5A83B',
    deep: '#784F08',
    copy: 'Watches every step of a run, retries the failures that are temporary and names the cause of the ones that are not.',
    gate: 'selfHealing',
  },
];

export const WORKFLOW_STAGES_AR: WorkflowStage[] = [
  {
    key: 'brainstorm',
    label: 'العصف الذهني وتفكيك الفكرة',
    tag: 'المرحلة ٠١ · هندسة الهدف',
    color: '#D9542B',
    deep: '#7A240E',
    copy: 'يفكّك الأفكار الخام أو الأوامر النصية أو أحداث الـ Webhook إلى مخطط هندسي مهيكل بمعايير واضحة ومسارات منطقية متفرعة.',
    gate: 'aiBuilder',
  },
  {
    key: 'workflow',
    label: 'محرك المسارات',
    tag: 'المرحلة ٠٢ · وساطة المحركات',
    color: '#2563EB',
    deep: '#0F296B',
    copy: 'يشغّل كل مسار على محرك الأتمتة الخاص بك عبر واجهته الرسمية، فلا يربط أحد العُقد يدويًا.',
    parts: ENGINE_ORDER,
  },
  {
    key: 'cognition',
    label: 'الذكاء الإدراكي البشري',
    tag: 'المرحلة ٠٣ · وكلاء مستقلون',
    color: '#8B5CF6',
    deep: '#3B1A78',
    copy: 'يقرأ الذكاء الاصطناعي المصدر وقواعدك، ثم يصوغ النتيجة — اللحظات التي تستحق القص ووصفًا لكل منصة. ولا يخرج شيء دون موافقتك.',
  },
  {
    key: 'mesh',
    label: 'الخزنة والتخزين السحابي',
    tag: 'المرحلة ٠٤ · تكامل البيانات',
    color: '#0D9488',
    deep: '#084C46',
    copy: 'يحفظ مفتاح كل حساب مربوط في خزنة مشفّرة بمعيار AES-256-GCM وكل ملف في تخزين سحابي، فيعمل المسار نيابةً عنك دون أن يرى كلمة مرور.',
    parts: ['storage', 'cloudSlots', 'webhookApi'],
  },
  {
    key: 'autonomous',
    label: 'التنفيذ الذاتي والتعافي التلقائي',
    tag: 'المرحلة ٠٥ · استدامة التشغيل',
    color: '#E5A83B',
    deep: '#784F08',
    copy: 'يراقب كل خطوة في التشغيل، ويعيد المحاولة حين يكون الفشل عابرًا، ويسمّي السبب حين لا يكون كذلك.',
    gate: 'selfHealing',
  },
];

export const MECHANICS = {
  eyebrow: 'Cognitive Workflow Engine',
  title: 'One Signal. Total Autonomous Execution.',
  lede: 'From a signal to a finished run in five stages — each one shows what it runs on today and what is still to come.',
  cardKicker: 'AUTONOMOUS BROKER CORE',
  cardTitle: 'One Intent',
  cardFoot: stageTallyLine(WORKFLOW_STAGES, 'en'),
  walk: 'Walk Through 5 Stages',
  walking: 'Walking 01 → 05...',
} as const;

export const MECHANICS_AR = {
  eyebrow: 'محرك التدفقات والذكاء الإدراكي',
  title: 'إشارة واحدة.. وتنفيذ ذاتي متكامل.',
  lede: 'من الإشارة إلى تشغيل مكتمل في خمس مراحل — كل مرحلة تُظهر ما تعمل عليه اليوم وما لم يُبنَ بعد.',
  cardKicker: 'نواة السمسار الذاتي',
  cardTitle: 'فكرة واحدة',
  cardFoot: stageTallyLine(WORKFLOW_STAGES_AR, 'ar'),
  walk: 'استعرض المراحل الخمس',
  walking: 'جاري الاستعراض...',
} as const;

export const SOURCE_COPY: Record<PlatformMark['key'], string> = {
  youtube: 'Vertical 9:16 Shorts. Punchy headline engineered so it never truncates in shelf recommendations, with links routed to the description.',
  facebook: 'Vertical Reels. The opening line carries the hook before the "See more" fold, rewritten automatically for feed retention.',
  instagram: '9:16 Reels paired with a high-contrast frame cover and context-aware tags woven naturally instead of dumped at the bottom.',
  tiktok: '9:16 framed with lower-third UI safe zones. Captions and tags share one character budget and are balanced together.',
  snapchat: 'Vertical Spotlight cut with edge-clean framing and zero dead air — audio hooks land in the very first second.',
};

export const SOURCE_COPY_AR: Record<PlatformMark['key'], string> = {
  youtube: 'Shorts رأسي ٩:١٦. يُكتب العنوان قصيرًا كي لا يُقتطع في التوصيات، وتُحال الروابط إلى الوصف.',
  facebook: 'Reels رأسي. السطر الأول من الوصف هو الخُطّاف — وما بعده ينطوي تحت «المزيد»، فيُعاد كتابته.',
  instagram: 'Reels ٩:١٦ بغلاف مقتطع من أفضل لقطة، وتُوزَّع الوسوم على السياق بدل رصّها في النهاية.',
  tiktok: '٩:١٦ بمساحة آمنة أسفل الشاشة لواجهة التطبيق. الوصف والوسوم في الحقل نفسه، فيُحسب طولهما معًا.',
  snapchat: 'Spotlight رأسي، بلا حروف على حافة الشاشة، ويبدأ الصوت من الثانية الأولى لا بعد مقدمة.',
};

/* ── the engines & infrastructure section ──────────────────────────────────
   One card per registry item. A card carries no state of its own — the
   section asks the registry, so a Soon card can never be typed as live again
   (it was: every entry here used to say `state: 'live'`). `protocol` and
   `call` describe the real call shape and are only shown while the item is
   built; they are the same in both languages because they are code. */

export type EnvironmentNodeId = EngineId | 'managedServers' | 'storage' | 'cloudSlots' | 'webhookApi';

export type EnvironmentNode = {
  id: EnvironmentNodeId;
  /** what it does — or, while its badge says Soon, what it will do */
  role: string;
  specs: readonly [string, string, string];
  protocol?: string;
  call?: string;
};

export type EnvironmentGroup = { title: string; nodes: readonly EnvironmentNode[] };

const N8N_CALL = 'POST <your-n8n>/webhook/clip-job · latest · publish';
const R2_CALL = 'S3 SigV4 · presigned GET · signed DELETE';

export const ENVIRONMENTS: readonly EnvironmentGroup[] = [
  {
    title: 'Automation engines',
    nodes: [
      {
        id: 'n8n',
        role: 'Your own n8n instance, connected with its URL and an API key',
        specs: ['Connection test', 'Webhook triggers', 'Run tracking'],
        protocol: 'REST API · WEBHOOKS',
        call: N8N_CALL,
      },
      {
        id: 'make',
        role: 'Visual scenarios with routers, iterators and error routes',
        specs: ['Scenario install', 'Webhook triggers', 'Run status'],
      },
      {
        id: 'zapier',
        role: 'Triggers and actions across thousands of apps',
        specs: ['Zap install', 'Catch hooks', 'Run status'],
      },
      {
        id: 'albato',
        role: 'No-code integrations with field mapping between apps',
        specs: ['Automation install', 'Field mapping', 'Run status'],
      },
    ],
  },
  {
    title: 'Servers, storage & APIs',
    nodes: [
      {
        id: 'managedServers',
        role: 'A server with n8n installed, set up for you — yours to own, run by our platform',
        specs: ['Your own server', 'n8n preinstalled', 'Kept running'],
      },
      {
        id: 'storage',
        role: 'Rendered files, read through short-lived signed links',
        specs: ['Private objects', 'Signed links', 'S3-compatible API'],
        protocol: 'S3 API · SIGNED URLS',
        call: R2_CALL,
      },
      {
        id: 'cloudSlots',
        role: 'Your own cloud storage — a workflow asks for the slot, you pick the provider',
        specs: ['Amazon S3', 'Google Cloud Storage', 'Azure Blob'],
      },
      {
        id: 'webhookApi',
        role: 'Send events in and read results out of any system you run',
        specs: ['Signed payloads', 'Idempotency keys', 'Replay protection'],
      },
    ],
  },
];

export const ENVIRONMENTS_AR: readonly EnvironmentGroup[] = [
  {
    title: 'محركات الأتمتة',
    nodes: [
      {
        id: 'n8n',
        role: 'نسختك الخاصة من n8n، تُربط بعنوانها ومفتاح API',
        specs: ['اختبار الاتصال', 'تشغيل عبر Webhook', 'متابعة التشغيلات'],
        protocol: 'REST API · WEBHOOKS',
        call: N8N_CALL,
      },
      {
        id: 'make',
        role: 'سيناريوهات مرئية بموجّهات وتكرار ومسارات للأخطاء',
        specs: ['تثبيت السيناريو', 'تشغيل عبر Webhook', 'حالة التشغيل'],
      },
      {
        id: 'zapier',
        role: 'مشغّلات وإجراءات عبر آلاف التطبيقات',
        specs: ['تثبيت الـZap', 'استقبال Webhook', 'حالة التشغيل'],
      },
      {
        id: 'albato',
        role: 'تكاملات بلا كود مع ربط الحقول بين التطبيقات',
        specs: ['تثبيت الأتمتة', 'ربط الحقول', 'حالة التشغيل'],
      },
    ],
  },
  {
    title: 'السيرفرات والتخزين والواجهات',
    nodes: [
      {
        id: 'managedServers',
        role: 'سيرفر عليه n8n نجهّزه لك — ملكك أنت، وتديره منصّتنا',
        specs: ['سيرفر ملكك', 'n8n مثبّت مسبقًا', 'يبقى شغّالًا'],
      },
      {
        id: 'storage',
        role: 'الملفات الناتجة، تُقرأ بروابط موقّعة قصيرة العمر',
        specs: ['ملفات خاصة', 'روابط موقّعة', 'واجهة متوافقة مع S3'],
        protocol: 'S3 API · SIGNED URLS',
        call: R2_CALL,
      },
      {
        id: 'cloudSlots',
        role: 'تخزينك السحابي أنت — المسار يطلب الخانة وأنت تختار المزوّد',
        specs: ['Amazon S3', 'Google Cloud Storage', 'Azure Blob'],
      },
      {
        id: 'webhookApi',
        role: 'أرسل الأحداث من أي نظام لديك واقرأ النتائج منه',
        specs: ['حمولات موقّعة', 'مفاتيح منع التكرار', 'حماية من الإعادة'],
      },
    ],
  },
];

export const ENV_SECTION = {
  eyebrow: '3D WORKFLOW & ENGINE INTEGRATIONS',
  title: 'One Broker Over Every Engine — One Engine at a Time.',
  lede: `Workflows run on ${engineReach('en')}. Anything marked ${SOON_EN} is planned and locked: it shows what it will do, and nothing on it runs yet.`,
  hint: 'ENGINES & INFRASTRUCTURE · SELECT A CARD FOR DETAILS',
  engineTally: `ENGINES · ${tallyLine(ENGINE_ORDER, 'en').toUpperCase()}`,
  coreKicker: 'UWUMAT9 BROKER CORE',
  coreTitle: 'One dashboard over your automation engine',
  notBuilt: 'Not built yet — nothing here runs.',
} as const;

export const ENV_SECTION_AR = {
  eyebrow: 'تكاملات الوورك فلو ثلاثية الأبعاد · 3D Workflow Mesh',
  title: 'سمسار واحد فوق كل المحركات — محركًا بعد محرك.',
  lede: `المسارات تعمل على ${engineReach('ar')}. كل ما عليه شارة «${SOON_AR}» مخطّط ومقفول: يعرض ما سيفعله، ولا شيء فيه يعمل بعد.`,
  hint: 'المحركات والبنية التحتية · اختر بطاقة لعرض تفاصيلها',
  engineTally: `المحركات · ${tallyLine(ENGINE_ORDER, 'ar')}`,
  coreKicker: 'نواة سمسار UwUMat9',
  coreTitle: 'لوحة واحدة فوق محرك الأتمتة الخاص بك',
  notBuilt: 'لم يُبنَ بعد — لا شيء هنا يعمل.',
} as const;

export const FEATURES: {
  icon: IconName;
  eyebrow: string;
  title: string;
  body: string;
  span: 5 | 7;
  ink?: boolean;
  pattern?: 'cut' | 'grid';
  demo?: 'clip' | 'caption' | 'gate' | 'feed';
}[] = [
  {
    icon: 'sparkles',
    eyebrow: 'AI Copilot & Broker Guard',
    title: 'Cognitive Agents with Guarded Execution',
    body: 'Read-only checks run straight away, while every action that changes something — publishing, scheduling, settings — passes one permission gate.',
    span: 7,
    ink: true,
    pattern: 'cut',
    demo: 'gate',
  },
  {
    icon: 'captions',
    eyebrow: 'Context-Aware Synthesis',
    title: 'Native Payloads Tailored per Destination',
    body: 'Whether formatting structured API schemas or crafting platform-native hooks and tags, the broker adapts every output to its target system.',
    span: 5,
    demo: 'caption',
  },
  {
    icon: 'scissors',
    eyebrow: 'Autonomous Media Pipeline',
    title: 'Semantic Clipping & 5-Network Dispatch',
    body: 'Ingests long-form recordings, isolates complete thoughts on sentence boundaries, and schedules across all 5 social networks automatically.',
    span: 7,
    pattern: 'grid',
    demo: 'clip',
  },
  {
    icon: 'team',
    eyebrow: 'Multi-Tenant Governance',
    title: 'Isolated Workspaces & Role Approvals',
    body: 'Enterprise governance supporting multi-brand organizations with granular Owner, Editor, and Reviewer permissions across every workflow.',
    span: 5,
    demo: 'feed',
  },
];

export const FEATURES_AR: typeof FEATURES = [
  {
    icon: 'sparkles',
    eyebrow: 'المساعد الذكي وحارس السمسار',
    title: 'وكلاء ذكاء اصطناعي بحوكمة فورية',
    body: 'أدوات الفحص تعمل فورًا، وكل إجراء يغيّر شيئًا — النشر والجدولة والإعدادات — يمرّ عبر بوابة صلاحيات واحدة.',
    span: 7,
    ink: true,
    pattern: 'cut',
    demo: 'gate',
  },
  {
    icon: 'captions',
    eyebrow: 'توليد وتكييف المخرجات',
    title: 'صياغة ذكية مخصّصة لكل وجهة',
    body: 'سواء كنت تمرّر بيانات مهيكلة بين الأنظمة أو تصيغ محتوى مخصّصًا لكل منصة، يكيّف السمسار المخرجات تلقائيًا.',
    span: 5,
    demo: 'caption',
  },
  {
    icon: 'scissors',
    eyebrow: 'خط إنتاج الوسائط الذاتي',
    title: 'قص دلالي ذكي ونشر عبر ٥ منصات',
    body: 'يستخرج المقاطع المكتملة المعنى من الفيديوهات الطويلة ويجدول نشرها عبر المنصات الخمس تلقائيًا.',
    span: 7,
    pattern: 'grid',
    demo: 'clip',
  },
  {
    icon: 'team',
    eyebrow: 'حوكمة الفرق والمؤسسات',
    title: 'مساحات عمل معزولة وصلاحيات دقيقة',
    body: 'حوكمة مؤسسية تدعم تعدد المساحات والوكالات مع صلاحيات دقيقة للمالك والمحرر والمراجع.',
    span: 5,
    demo: 'feed',
  },
];

export const TEAM_FEED: { name: string; status: string }[] = [
  { name: 'Mahmoud', status: 'Reviewing' },
  { name: 'Sara', status: 'Orchestrating' },
  { name: 'Karim', status: 'Deploying' },
];

export const TEAM_FEED_AR: { name: string; status: string }[] = [
  { name: 'محمود', status: 'يراجع' },
  { name: 'سارة', status: 'تؤتمت' },
  { name: 'كريم', status: 'ينفّذ' },
];

type Step = {
  icon: IconName;
  n: string;
  title: string;
  body: string;
  /** registry items the step depends on, each shown with its own state */
  parts?: readonly BrokerItemId[];
};

export const STEPS: Step[] = [
  {
    icon: 'upload',
    n: '01',
    title: 'Define Intent or Trigger',
    body: 'Start from a source: a long-form video, an incoming webhook, or an idea described in your own words.',
    parts: ['aiBuilder', 'webhookApi'],
  },
  {
    icon: 'check-circle',
    n: '02',
    title: 'Approve the Blueprint',
    body: 'Every workflow run, AI decision, or generated asset arrives with clear diagnostics and confidence scores. Approve or refine in one click.',
  },
  {
    icon: 'send',
    n: '03',
    title: 'Run on Your Engine',
    body: 'Approved work runs on your automation engine and is published to the networks you connected.',
    parts: ENGINE_ORDER,
  },
];

export const STEPS_AR: Step[] = [
  {
    icon: 'upload',
    n: '٠١',
    title: 'أدخل الفكرة أو الحدث المبدئي',
    body: 'ابدأ من مصدر: فيديو طويل، أو Webhook وارد، أو فكرة تكتبها بكلماتك.',
    parts: ['aiBuilder', 'webhookApi'],
  },
  {
    icon: 'check-circle',
    n: '٠٢',
    title: 'راجع واعتمد المسار',
    body: 'تظهر كل مخرجات الذكاء الاصطناعي وخطوات التنفيذ مع تشخيص دقيق وتقييم واضح. اعتمد أو عدّل بضغطة واحدة.',
  },
  {
    icon: 'send',
    n: '٠٣',
    title: 'التشغيل على محركك',
    body: 'يعمل ما اعتمدته على محرك الأتمتة الخاص بك ويُنشر على المنصات التي ربطتها.',
    parts: ENGINE_ORDER,
  },
];

export const CLOSING = {
  title: 'Ready to automate any idea with the UwUMat9 Broker?',
  lede: 'Start free on the dashboard today, or talk to our team about a workflow built for your business.',
  primary: 'Start Free Now',
  secondary: 'Talk to Engineering',
} as const;

export const CLOSING_AR = {
  title: 'جاهز لأتمتة أي فكرة عبر سمسار UwUMat9 الذكي؟',
  lede: 'ابدأ مجانًا الآن على لوحة التحكم، أو تواصل مع فريقنا بشأن مسار أتمتة مبني لعملك.',
  primary: 'ابدأ مجانًا الآن',
  secondary: 'تواصل مع الفريق',
} as const;

const EN_PLAN_META: Record<string, { name: string; per: string; note: string }> = {
  free: {
    name: 'Starter (Free)',
    per: 'Free during launch beta',
    note: 'Full trial of the AI clipping & multi-platform publishing pipeline',
  },
  creator: {
    name: 'Creator',
    per: 'Contact us to activate',
    note: 'For daily creators running an always-on content calendar',
  },
  pro: {
    name: 'Pro Studio',
    per: 'Contact us to activate',
    note: 'For small teams managing multiple channels simultaneously',
  },
  business: {
    name: 'Enterprise & Agency',
    per: 'Custom enterprise SLA',
    note: 'High-volume production, dedicated infrastructure, and multi-seat teams',
  },
};

export const TIERS: {
  name: string;
  amount: number;
  per: string;
  note: string;
  featured: boolean;
  cta: string;
  href: string;
  rows: string[];
}[] = PLAN_ORDER.map((id) => {
  const plan = PLANS[id];
  const meta = EN_PLAN_META[id] ?? { name: plan.id, per: '', note: '' };
  const free = id === 'free';
  return {
    name: meta.name,
    amount: 0,
    per: meta.per,
    note: meta.note,
    featured: id === 'creator',
    cta: free ? 'Start Free' : 'Contact Sales',
    href: free ? 'https://dashboard.uwumat9.com/signup' : '/contact',
    rows: [
      `${siteNumEn.format(plan.monthlySourceVideos)} source videos / month`,
      `Up to ${siteNumEn.format(monthlyReelAllowance(plan))} short clips / month`,
      `${siteNumEn.format(plan.seats)} workspace ${plan.seats === 1 ? 'seat' : 'seats'}`,
      'All 5 social networks + automation broker & smart scheduling',
      ...(id === 'free' ? [] : ['Priority engineering support & real-time alerts']),
      ...(id === 'business' ? ['Custom workflows on request'] : []),
    ],
  };
});

export const TIERS_AR: typeof TIERS = PLAN_ORDER.map((id) => {
  const plan = PLANS[id];
  const free = id === 'free';
  return {
    name: plan.nameAr,
    amount: 0,
    per: plan.priceNoteAr,
    note: plan.taglineAr,
    featured: id === 'creator',
    cta: free ? 'ابدأ مجانًا' : 'تواصل معنا للترقية',
    href: free ? 'https://dashboard.uwumat9.com/signup' : '/contact',
    rows: [
      `${siteNumAr.format(plan.monthlySourceVideos)} فيديو مصدر شهريًا`,
      `حتى ${siteNumAr.format(monthlyReelAllowance(plan))} مقطعًا قصيرًا في الشهر`,
      `${siteNumAr.format(plan.seats)} من المقاعد في مساحة العمل`,
      'ربط المنصات الخمس + محركات الأتمتة والجدولة',
      ...(id === 'free' ? [] : ['دعم فني ذو أولوية وتنبيهات فورية']),
      ...(id === 'business' ? ['مسارات مخصّصة عند الطلب'] : []),
    ],
  };
});

export const FAQ: { q: string; a: string }[] = [
  {
    q: 'What is the "Unified Automation Broker" in UwUMat9?',
    a: `It is the control plane between you and your automation engine — ${engineReach('en')}. Instead of hand-wiring webhook graphs, the broker triggers the runs, tracks their status and keeps the credentials AES-256-GCM encrypted in one place.`,
  },
  {
    q: 'How does the AI studio decide which moments to clip from a long video?',
    a: 'The pipeline transcribes the audio track first, then scores semantic blocks that contain a complete, self-contained hook and payoff. Every candidate clip is presented with a virality score and exact source timestamp so you can review and approve with confidence.',
  },
  {
    q: 'Will UwUMat9 ever publish anything without my permission?',
    a: 'No. By default, no clip leaves the review queue without your explicit sign-off. Full autonomous publishing is an opt-in workspace toggle that you can enable or pause at any time from Settings.',
  },
  {
    q: 'What happens if one social platform fails or a workflow engine hiccups?',
    a: 'The Broker isolates the fault to the affected destination while completing delivery on the remaining platforms. It immediately surfaces a root-cause diagnostic (such as an expired OAuth token or a failed run on your automation engine) alongside a one-click reconnect action.',
  },
  {
    q: 'How are my OAuth tokens and cloud credentials secured?',
    a: 'All OAuth tokens and webhook secrets are encrypted at rest using AES-256-GCM with strict multi-tenant workspace isolation. Raw credentials are never exposed to the browser after saving.',
  },
  {
    q: 'How do I get started or upgrade my workspace tier?',
    a: 'The Starter tier is available immediately upon signup with no credit card required. Creator, Pro Studio, and Enterprise tiers can be activated directly through our team or from the Billing tab inside the dashboard.',
  },
];

export const FAQ_AR: { q: string; a: string }[] = [
  {
    q: 'ما هو «السمسار الموحّد للأتمتة» (Automation Broker) في UwUMat9؟',
    a: `هو طبقة القيادة بينك وبين محرك الأتمتة — ${engineReach('ar')}. بدل ربط تدفقات الـWebhook يدويًا، يطلق السمسار التشغيلات ويتابع حالتها ويحفظ المفاتيح مشفّرة بمعيار AES-256-GCM في مكان واحد.`,
  },
  {
    q: 'كيف يختار الاستوديو اللحظات التي يقصّها من الفيديو الطويل؟',
    a: 'يفرّغ الصوت أولًا بالذكاء الاصطناعي، ثم يبحث عن المواضع التي تحوي فكرة مكتملة البداية والنهاية. يخرج كل مقطع بدرجة تقييم واضحة مع إشارته الزمنية في الفيديو الأصلي لتراجعه وتعتمد نشره بثقة.',
  },
  {
    q: 'هل ينشر النظام أي محتوى دون موافقتي؟',
    a: 'لا. لا يغادر أي مقطع إلى أي منصة قبل موافقتك الصريحة، وتبقى صلاحية النشر التلقائي الكامل خيارًا إضافيًا تتحكم في تفعيله أو إيقافه من الإعدادات.',
  },
  {
    q: 'ماذا يحدث إن تعذّر النشر على إحدى المنصات أو توقّف محرك الأتمتة؟',
    a: 'يعزل السمسار الخطأ في المنصة المتأثرة فقط ويكمل النشر على بقية المنصات، ثم يعرض تشخيصًا فوريًا للسبب (مثل انتهاء صلاحية رمز OAuth أو فشل تشغيلة على محرك الأتمتة) مع زر إصلاح مباشر.',
  },
  {
    q: 'كيف تُحمى بياناتي ومفاتيح الربط السحابية؟',
    a: 'تُشفَّر جميع رموز OAuth ومفاتيح الويبهوك بمعيار AES-256-GCM على الخادم مع عزل كامل لكل مؤسسة (Multi-Tenant Isolation)، ولا تُرسل المفاتيح السرية إلى المتصفح أبدًا.',
  },
  {
    q: 'كيف يتم الاشتراك أو الترقية بين الباقات؟',
    a: 'الباقة المجانية متاحة فورًا بالتسجيل دون بطاقة ائتمان. أمّا باقات صناع المحتوى والمؤسسات فتُفعَّل عبر التواصل المباشر مع فريقنا أو من قسم الفوترة في لوحة التحكم.',
  },
];

export const FOOT_COLS: { title: string; links: { label: string; href: string }[] }[] = [
  {
    title: 'Platform',
    links: [
      { label: 'How It Works', href: '/#how' },
      { label: 'Automation Broker', href: '/#broker' },
      { label: 'Features & Architecture', href: '/features' },
      { label: 'Pricing & Plans', href: '/pricing' },
      { label: 'FAQ', href: '/faq' },
    ],
  },
  {
    title: 'Company',
    links: [
      { label: 'About UwUMat9', href: '/about' },
      { label: 'Partners & Integrations', href: '/partners' },
      { label: 'Careers', href: '/careers' },
      { label: 'Contact Us', href: '/contact' },
    ],
  },
  {
    title: 'Dashboard',
    links: [
      { label: 'Sign In', href: 'https://dashboard.uwumat9.com/login' },
      { label: 'Create Free Account', href: 'https://dashboard.uwumat9.com/signup' },
      { label: 'Reset Password', href: 'https://dashboard.uwumat9.com/forgot' },
      { label: 'Open Studio', href: 'https://dashboard.uwumat9.com/overview' },
    ],
  },
  {
    title: 'Legal & Security',
    links: [
      { label: 'Terms of Service', href: '/terms' },
      { label: 'Privacy Policy', href: '/privacy' },
      { label: 'Acceptable Use Policy', href: '/aup' },
      { label: 'Data Deletion (Meta)', href: '/data-deletion' },
    ],
  },
];

export const FOOT_COLS_AR: { title: string; links: { label: string; href: string }[] }[] = [
  {
    title: 'المنصة',
    links: [
      { label: 'كيف يعمل', href: '/#how' },
      { label: 'سمسار الأتمتة', href: '/#broker' },
      { label: 'المميزات والمعمارية', href: '/features' },
      { label: 'الباقات والأسعار', href: '/pricing' },
      { label: 'الأسئلة الشائعة', href: '/faq' },
    ],
  },
  {
    title: 'الشركة',
    links: [
      { label: 'عن UwUMat9', href: '/about' },
      { label: 'الشركاء والتكاملات', href: '/partners' },
      { label: 'الوظائف', href: '/careers' },
      { label: 'تواصل معنا', href: '/contact' },
    ],
  },
  {
    title: 'لوحة التحكم',
    links: [
      { label: 'تسجيل الدخول', href: 'https://dashboard.uwumat9.com/login' },
      { label: 'إنشاء حساب مجاني', href: 'https://dashboard.uwumat9.com/signup' },
      { label: 'استعادة كلمة السر', href: 'https://dashboard.uwumat9.com/forgot' },
      { label: 'دخول الاستوديو', href: 'https://dashboard.uwumat9.com/overview' },
    ],
  },
  {
    title: 'القانونية والأمان',
    links: [
      { label: 'شروط الخدمة', href: '/terms' },
      { label: 'سياسة الخصوصية', href: '/privacy' },
      { label: 'سياسة الاستخدام المقبول', href: '/aup' },
      { label: 'حذف البيانات (Meta)', href: '/data-deletion' },
    ],
  },
];

/* ── the hero's dashboard preview ───────────────────────────────────────────
   It runs on demo rows (`lib/_demo`), so what it says has to say so: a button
   there adds sample data, it does not dispatch anything. */
export const FRAME = {
  sampleBatch: 'Add Sample Batch',
  sampleTitle: 'Sample batch added',
  sampleMessage: 'Preview data only — nothing was sent.',
  trendSub: (total: number) => `${siteNumEn.format(total)} events · sample data`,
} as const;

export const FRAME_AR = {
  sampleBatch: 'أضف دفعة تجريبية',
  sampleTitle: 'أُضيفت دفعة تجريبية',
  sampleMessage: 'بيانات للعرض فقط — لم يُرسَل شيء.',
  trendSub: (total: number) => `الأحداث: ${siteNumAr.format(total)} · بيانات تجريبية`,
} as const;

export const STEPS_HEAD = { label: 'HOW A RUN MOVES · 3 PHASES' } as const;
export const STEPS_HEAD_AR = { label: 'كيف يمضي التشغيل · ٣ مراحل' } as const;

/** The footer's chips: one plain fact, then registry items that carry their own state. */
const FOOTER_CHIP_IDS = ['storage', 'cloudSlots'] as const satisfies readonly BrokerItemId[];

export const FOOTER = {
  tagline: 'The Intelligent Automation Broker',
  blurb: `An automation broker over your workflow engine — ${engineReach('en')} — with publishing to five social networks.`,
  chipIds: FOOTER_CHIP_IDS,
} as const;

export const FOOTER_AR = {
  tagline: 'سمسار الأتمتة الإدراكي الموحّد',
  blurb: `سمسار أتمتة فوق محرك المسارات الخاص بك — ${engineReach('ar')} — مع النشر على خمس منصات اجتماعية.`,
  chipIds: FOOTER_CHIP_IDS,
} as const;

/** `app/page.tsx` metadata — English, like every other `<meta>` on the site. */
export const SITE_META = {
  description: `Run workflows, AI steps and media pipelines from one command center — on ${engineReach('en')}.`,
  ogDescription: `Turn an idea into a workflow that runs by itself — on ${engineReach('en')}.`,
} as const;

export function getSiteContent(locale: Locale = 'en') {
  const isAr = locale === 'ar';
  return {
    BROKER_NAME: isAr ? BROKER_NAME_AR : BROKER_NAME,
    FRAME: isAr ? FRAME_AR : FRAME,
    STEPS_HEAD: isAr ? STEPS_HEAD_AR : STEPS_HEAD,
    FOOTER: isAr ? FOOTER_AR : FOOTER,
    siteNum: isAr ? siteNumAr : siteNumEn,
    PLATFORMS: isAr ? PLATFORMS_AR : PLATFORMS,
    PLATFORM_MARKS: isAr ? PLATFORM_MARKS_AR : PLATFORM_MARKS,
    WORKFLOW_STAGES: isAr ? WORKFLOW_STAGES_AR : WORKFLOW_STAGES,
    HERO: isAr ? HERO_AR : HERO,
    HEADLINE_ROTATE: isAr ? HEADLINE_ROTATE_AR : HEADLINE_ROTATE,
    SLIDES: isAr ? SLIDES_AR : SLIDES,
    NAV_LINKS: isAr ? NAV_LINKS_AR : NAV_LINKS,
    FACTS: isAr ? FACTS_AR : FACTS,
    MECHANICS: isAr ? MECHANICS_AR : MECHANICS,
    SOURCE_COPY: isAr ? SOURCE_COPY_AR : SOURCE_COPY,
    ENVIRONMENTS: isAr ? ENVIRONMENTS_AR : ENVIRONMENTS,
    ENV_SECTION: isAr ? ENV_SECTION_AR : ENV_SECTION,
    FEATURES: isAr ? FEATURES_AR : FEATURES,
    TEAM_FEED: isAr ? TEAM_FEED_AR : TEAM_FEED,
    STEPS: isAr ? STEPS_AR : STEPS,
    CLOSING: isAr ? CLOSING_AR : CLOSING,
    TIERS: isAr ? TIERS_AR : TIERS,
    FAQ: isAr ? FAQ_AR : FAQ,
    FOOT_COLS: isAr ? FOOT_COLS_AR : FOOT_COLS,
  };
}
