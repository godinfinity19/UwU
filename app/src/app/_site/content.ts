/**
 * Every string on the public site, in one file — bilingual (`en` default + `ar`).
 */

import { PLANS, PLAN_ORDER, monthlyReelAllowance } from '@/lib/plans/catalog';
import type { Locale } from '@/lib/i18n';
import type { IconName } from '@/components/ui/Icon';

export const siteNumEn = new Intl.NumberFormat('en-US');
export const siteNumAr = new Intl.NumberFormat('ar-EG', { numberingSystem: 'arab' });
export const siteNum = siteNumEn;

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
};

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
  description:
    'UwUMat9 is the cognitive orchestration layer that turns any idea, business logic, or creative pipeline into an autonomous system — mediating between AI agents, n8n, Zapier, Albato, Make, cloud APIs, and global networks from one command center.',
  placeholder: 'Describe any workflow idea, webhook, or system you want to automate...',
  cta: 'Start Automating',
  micro: '',
  invalid: '',
} as const;

export const HERO_AR = {
  title: 'سمسار أتمتة واحد،',
  description:
    'UwUMat9 هو طبقة الوساطة الإدراكية التي تحوّل أي فكرة أو منطق برمجي أو خط إنتاج رقمي إلى منظومة ذاتية التشغيل — ليربط وكلاء الذكاء الاصطناعي ومحركات n8n وZapier وAlbato وMake والأنظمة السحابية في مركز قيادة واحد.',
  placeholder: 'اكتب أي فكرة أتمتة، أو رابط نظام، أو عملية تريد تشغيلها تلقائيًا...',
  cta: 'ابدأ الأتمتة',
  micro: '',
  invalid: '',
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
    label: 'Every Engine Unified',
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
    label: 'يوحّد كل محركات الأتمتة',
    gradient: 'linear-gradient(90deg, #0D9488 0%, #2563EB 52%, #7C3AED 100%)',
  },
  {
    label: 'بتنفيذ ذاتي كامل',
    gradient: 'linear-gradient(90deg, #18171A 0%, #D9542B 55%, #FF8A5C 100%)',
  },
];

export const SLIDES: Slide[] = [
  {
    scene: 'broker-matrix',
    src: '/site/broker-core.jpg',
    badge: 'BROKER CORE',
    metric: '4 Engines · 1 Plane',
    title: 'Unified Multi-Engine Broker',
    subtitle: 'Orchestrate n8n, Zapier, Albato & Make without raw node chaos',
    accent: '#FF7A45',
    secondary: '#D9542B',
    href: '#broker',
  },
  {
    scene: 'neural-cognition',
    src: '/site/cognitive-ai.jpg',
    badge: 'COGNITIVE AI',
    metric: 'Autonomous Agents',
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
    metric: 'Zero-Code Blueprint',
    title: 'Automate Any Idea Instantly',
    subtitle: 'Turn raw concepts or webhooks into live multi-branch pipelines',
    accent: '#38BDF8',
    secondary: '#2563EB',
    href: '#how',
  },
  {
    scene: 'cloud-vault',
    src: '/site/cloud-vault.jpg',
    badge: 'ZERO-TRUST MESH',
    metric: 'AES-256-GCM',
    title: 'Multi-Cloud Encrypted Fabric',
    subtitle: 'Isolated tenant vaults across AWS, Google Cloud & Azure',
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
    metric: '99.98% Reliability',
    title: 'Self-Healing Fault Isolation',
    subtitle: 'Instant root-cause diagnostics and automatic retry routing',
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
    metric: '٤ محركات · واجهة واحدة',
    title: 'سمسار الأتمتة الموحّد',
    subtitle: 'قُد n8n وZapier وAlbato وMake دون فوضى العُقد البرمجية',
    accent: '#FF7A45',
    secondary: '#D9542B',
    href: '#broker',
  },
  {
    scene: 'neural-cognition',
    src: '/site/cognitive-ai.jpg',
    badge: 'ذكاء إدراكي',
    metric: 'وكلاء مستقلون',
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
    metric: 'مخطط هندسي فوري',
    title: 'أتمت أي فكرة تخطر ببالك',
    subtitle: 'حوّل الأفكار أو الـ Webhooks إلى مسارات أتمتة حية متعددة الفروع',
    accent: '#38BDF8',
    secondary: '#2563EB',
    href: '#how',
  },
  {
    scene: 'cloud-vault',
    src: '/site/cloud-vault.jpg',
    badge: 'نسيج سحابي مشفّر',
    metric: 'AES-256-GCM',
    title: 'بنية سحابية معزولة وآمنة',
    subtitle: 'خزائن مفاتيح مشفّرة عبر AWS وGoogle Cloud وAzure',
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
    metric: '٩٩.٩٨٪ استقرار',
    title: 'عزل الأعطال والتعافي الذاتي',
    subtitle: 'تشخيص لحظي للأخطاء وإعادة توجيه تلقائية للمهام',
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

export const FACTS: { label: string; value: number; suffix?: string; note: string }[] = [
  { label: 'Cognitive workflow stages', value: 5, note: 'Intent · DAG Routing · AI Cognition · Cloud Mesh · Execution' },
  { label: 'Automation engines wired', value: 4, note: 'n8n · Zapier · Albato · Make' },
  { label: 'Cloud environments', value: 3, note: 'AWS · Google Cloud · Microsoft Azure' },
  { label: 'Human step required', value: 1, note: 'Approve & command — everything else runs autonomously' },
];

export const FACTS_AR: { label: string; value: number; suffix?: string; note: string }[] = [
  { label: 'مراحل هندسية للأتمتة', value: 5, note: 'تفكيك الفكرة · توجيه المسارات · ذكاء إدراكي · ربط سحابي · تنفيذ' },
  { label: 'محركات أتمتة مدعومة', value: 4, note: 'n8n · Zapier · Albato · Make' },
  { label: 'بيئات سحابية متوافقة', value: 3, note: 'AWS · Google Cloud · Microsoft Azure' },
  { label: 'خطوات تقع عليك', value: 1, note: 'التوجيه والاعتماد — والباقي يعمل تلقائيًا' },
];

export const WORKFLOW_STAGES: WorkflowStage[] = [
  {
    key: 'brainstorm',
    label: 'Cognitive Brainstorming',
    tag: 'STAGE 01 · INTENT PARSING',
    color: '#D9542B',
    deep: '#7A240E',
    copy: 'Decomposes raw human ideas, natural-language prompts, or incoming webhooks into a structured architectural blueprint with clear parameters and branching logic.',
  },
  {
    key: 'workflow',
    label: 'Multi-Engine Workflow DAG',
    tag: 'STAGE 02 · BROKER ROUTING',
    color: '#2563EB',
    deep: '#0F296B',
    copy: 'Dynamically brokers execution across n8n, Zapier, Albato, and Make — routing each sub-task to the optimal engine without brittle manual node-wiring.',
  },
  {
    key: 'cognition',
    label: 'Human-Grade AI Cognition',
    tag: 'STAGE 03 · NEURAL AGENTS',
    color: '#8B5CF6',
    deep: '#3B1A78',
    copy: 'Autonomous AI agents reason over live context, make nuanced human-like decisions, synthesize media or structured payloads, and adapt to edge cases on the fly.',
  },
  {
    key: 'mesh',
    label: 'Universal API & Cloud Mesh',
    tag: 'STAGE 04 · DATA FABRIC',
    color: '#0D9488',
    deep: '#084C46',
    copy: 'Bridges databases, webhooks, cloud storage (AWS, GCP, Azure), and external SaaS APIs into one unified, AES-256-GCM encrypted execution fabric.',
  },
  {
    key: 'autonomous',
    label: 'Self-Healing Execution',
    tag: 'STAGE 05 · LIVE TELEMETRY',
    color: '#E5A83B',
    deep: '#784F08',
    copy: 'Monitors every micro-step with real-time telemetry — isolating faults, auto-retrying transient failures, and dispatching outputs across every target system and network.',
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
  },
  {
    key: 'workflow',
    label: 'توجيه مسارات الأتمتة (DAG)',
    tag: 'المرحلة ٠٢ · وساطة المحركات',
    color: '#2563EB',
    deep: '#0F296B',
    copy: 'يتوسط بذكاء بين محركات n8n وZapier وAlbato وMake، ويوجه كل مهمة فرعية إلى المحرك الأمثل دون الحاجة لربط العُقد البرمجية يدويًا.',
  },
  {
    key: 'cognition',
    label: 'الذكاء الإدراكي البشري',
    tag: 'المرحلة ٠٣ · وكلاء مستقلون',
    color: '#8B5CF6',
    deep: '#3B1A78',
    copy: 'وكلاء ذكاء اصطناعي يحللون السياق الحي، ويتخذون قرارات إدراكية تحاكي العقل البشري، ويعالجون البيانات والمحتوى والوسائط لحظيًا.',
  },
  {
    key: 'mesh',
    label: 'نسيج الربط السحابي والأنظمة',
    tag: 'المرحلة ٠٤ · تكامل البيانات',
    color: '#0D9488',
    deep: '#084C46',
    copy: 'يربط قواعد البيانات والـ Webhooks والتخزين السحابي (AWS وGCP وAzure) والواجهات البرمجية في نسيج موحّد مشفّر بمعيار AES-256-GCM.',
  },
  {
    key: 'autonomous',
    label: 'التنفيذ الذاتي والتعافي التلقائي',
    tag: 'المرحلة ٠٥ · استدامة التشغيل',
    color: '#E5A83B',
    deep: '#784F08',
    copy: 'يراقب كل خطوة لحظيًا — يعزل الأعطال تلقائيًا، ويعيد المحاولة الذكية عند الطوارئ، ويوصل المخرجات النهائية لكل الأنظمة والقنوات.',
  },
];

export const MECHANICS = {
  eyebrow: 'Cognitive Workflow Engine',
  title: 'One raw idea in, and the Broker engineers the entire autonomous workflow.',
  lede: 'Start with any concept, trigger, or media source. UwUMat9 decomposes the intent, routes tasks across cognitive AI agents and global automation engines, and executes the entire pipeline autonomously.',
  cardKicker: 'AUTONOMOUS BROKER CORE',
  cardTitle: 'One Intent',
  cardFoot: '1 idea in · 5 cognitive stages live',
} as const;

export const MECHANICS_AR = {
  eyebrow: 'محرك التدفقات والذكاء الإدراكي',
  title: 'فكرة واحدة تدخل، والسمسار يبني منظومة الأتمتة الكاملة.',
  lede: 'ابدأ بأي فكرة أو حدث برمجي أو مصدر محتوى. يقوم UwUMat9 بتفكيك الهدف، وتوجيه المهام عبر وكلاء الذكاء الإدراكي ومحركات الأتمتة العالمية، وتشغيل المسار بالكامل ذاتيًا.',
  cardKicker: 'نواة السمسار الذاتي',
  cardTitle: 'فكرة واحدة',
  cardFoot: 'فكرة واحدة · ٥ مراحل هندسية متزامنة',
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

export const ENVIRONMENTS: {
  name: string;
  state: 'live' | 'soon';
  lines: [string, string];
}[] = [
  { name: 'n8n', state: 'live', lines: ['Primary Workflow Engine', 'Self-hosted · AES-256 encrypted'] },
  { name: 'AWS & Cloud', state: 'live', lines: ['Amazon S3 · Cloudflare R2', 'Cloud storage & execution fabric'] },
  { name: 'Zapier', state: 'live', lines: ['Unified Webhook Gateway', 'Instant bridge to 6,000+ apps'] },
  { name: 'Albato', state: 'live', lines: ['Advanced Sync Broker', 'Event routing & smart alerts'] },
  { name: 'Make', state: 'soon', lines: ['Multi-branch Scenarios', 'Direct broker-layer orchestration'] },
];

export const ENVIRONMENTS_AR: {
  name: string;
  state: 'live' | 'soon';
  lines: [string, string];
}[] = [
  { name: 'n8n', state: 'live', lines: ['محرك التدفقات الأساسي', 'خادمك الخاص · تشفير AES-256'] },
  { name: 'AWS & Cloud', state: 'live', lines: ['Amazon S3 · Cloudflare R2', 'النسيج السحابي والتخزين المؤتمت'] },
  { name: 'Zapier', state: 'live', lines: ['بوابة Webhook الموحّدة', 'ربط فوري مع +6,000 تطبيق'] },
  { name: 'Albato', state: 'live', lines: ['وسيط المزامنة المتقدم', 'توجيه الأحداث والتنبيهات'] },
  { name: 'Make', state: 'soon', lines: ['سيناريوهات متعددة المسارات', 'ربط مباشر عبر طبقة السمسار'] },
];

export const ENV_SECTION = {
  eyebrow: 'Unified Broker Architecture',
  title: 'An intelligent control plane above automation engines, AI agents & cloud storage',
  lede: 'UwUMat9 operates as an engine-agnostic Automation Broker orchestrating n8n, Zapier, Albato, and Make on top of AWS, Google Cloud, and Azure — with strict multi-tenant isolation and AES-256-GCM credential encryption.',
} as const;

export const ENV_SECTION_AR = {
  eyebrow: 'معمارية السمسار الموحّد · Broker Architecture',
  title: 'طبقة قيادة ذكية فوق محركات الأتمتة والوكلاء والسحابة',
  lede: 'يعمل UwUMat9 كسمسار أتمتة موحّد (Engine-Agnostic Automation Broker) يدير n8n وZapier وAlbato وMake فوق بنية AWS وGoogle Cloud وAzure، مع عزل كامل لبيانات كل عميل وتشفير المفاتيح.',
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
    title: 'Cognitive AI agents that drive automation engines safely',
    body: 'Turn natural-language ideas into live multi-engine workflows. Diagnostic tools run instantaneously, while every mutating workflow or external action passes through a unified permission gate.',
    span: 7,
    ink: true,
    pattern: 'cut',
    demo: 'gate',
  },
  {
    icon: 'captions',
    eyebrow: 'Context-Aware Synthesis',
    title: 'Dynamic payloads & native copy tailored for every destination',
    body: 'Whether formatting structured API schemas or crafting platform-native hooks and tags, the broker adapts every output to its target system.',
    span: 5,
    demo: 'caption',
  },
  {
    icon: 'scissors',
    eyebrow: 'Autonomous Media Pipeline',
    title: 'Built-in AI studio for semantic clipping & multi-network dispatch',
    body: 'Includes a complete media automation engine that ingests long-form recordings, isolates complete thoughts on sentence boundaries, and schedules across all 5 social networks.',
    span: 7,
    pattern: 'grid',
    demo: 'clip',
  },
  {
    icon: 'team',
    eyebrow: 'Teams & Multi-Tenant Governance',
    title: 'Isolated workspaces and clear approval queues',
    body: 'Enterprise governance supporting multi-brand organizations with granular Owner, Editor, and Reviewer permissions across every workflow.',
    span: 5,
    demo: 'feed',
  },
];

export const FEATURES_AR: typeof FEATURES = [
  {
    icon: 'sparkles',
    eyebrow: 'المساعد الذكي وحارس السمسار',
    title: 'وكلاء ذكاء اصطناعي يقودون محركات الأتمتة بأمان',
    body: 'حوّل أفكارك إلى مسارات أتمتة حية عبر المحركات المختلفة. أدوات القراءة والتشخيص فورية، وعمليات التنفيذ والتعديل تمرّ عبر بوابة صلاحيات موحّدة تحت إشرافك.',
    span: 7,
    ink: true,
    pattern: 'cut',
    demo: 'gate',
  },
  {
    icon: 'captions',
    eyebrow: 'توليد وتكييف المخرجات الذكي',
    title: 'صياغة مخصّصة للبيانات والمحتوى حسب كل وجهة',
    body: 'سواء كنت تمرّر بيانات مهيكلة بين الأنظمة أو تصيغ محتوى مخصّصًا لكل منصة، يكيّف السمسار المخرجات تلقائيًا لتلائم كل وجهة.',
    span: 5,
    demo: 'caption',
  },
  {
    icon: 'scissors',
    eyebrow: 'خط إنتاج الوسائط الذاتي',
    title: 'استوديو ذكاء اصطناعي مدمج للقص والنشر المتزامن',
    body: 'يضم النظام محرك وسائط متكاملًا يستخرج المقاطع المكتملة المعنى من الفيديوهات الطويلة ويجدول نشرها عبر المنصات الخمس تلقائيًا.',
    span: 7,
    pattern: 'grid',
    demo: 'clip',
  },
  {
    icon: 'team',
    eyebrow: 'حوكمة الفرق والمؤسسات',
    title: 'مساحات عمل معزولة وطوابير اعتماد واضحة',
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

export const STEPS: { icon: IconName; n: string; title: string; body: string }[] = [
  {
    icon: 'upload',
    n: '01',
    title: 'Define Intent or Trigger',
    body: 'Connect a webhook, API source, long-form media, or describe any automation idea. The broker parses the intent and blueprints the pipeline.',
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
    title: 'Autonomous Multi-Engine Execution',
    body: 'Approved tasks dispatch across n8n, Zapier, Albato, Make, cloud APIs, and social networks with real-time fault isolation.',
  },
];

export const STEPS_AR: { icon: IconName; n: string; title: string; body: string }[] = [
  {
    icon: 'upload',
    n: '٠١',
    title: 'أدخل الفكرة أو الحدث المبدئي',
    body: 'اربط Webhook أو واجهة برمجية أو ملف وسائط، أو اكتب فكرة الأتمتة التي تريدها. يقوم السمسار بتحليل الهدف وبناء مسار التنفيذ.',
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
    title: 'تنفيذ ذاتي عبر المحركات والمنصات',
    body: 'تنطلق المهام المعتمدة عبر n8n وZapier وAlbato وMake والواجهات السحابية وقنوات النشر مع عزل فوري لأي خطأ.',
  },
];

export const CLOSING = {
  title: 'Ready to automate any idea with the UwUMat9 Broker?',
  lede: 'Start free on the dashboard today, or talk with our engineering team to provision a dedicated enterprise automation environment.',
  primary: 'Start Free Now',
  secondary: 'Talk to Engineering',
} as const;

export const CLOSING_AR = {
  title: 'جاهز لأتمتة أي فكرة عبر سمسار UwUMat9 الذكي؟',
  lede: 'ابدأ مجانًا الآن على لوحة التحكم، أو تواصل مع فريقنا الهندسي لتهيئة بيئة أتمتة مخصّصة لمؤسستك.',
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
      ...(id === 'business' ? ['Custom workflow provisioning & dedicated server hooks'] : []),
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
      ...(id === 'business' ? ['تهيئة هندسية مخصّصة وربط خوادم خاصة'] : []),
    ],
  };
});

export const FAQ: { q: string; a: string }[] = [
  {
    q: 'What is the "Unified Automation Broker" in UwUMat9?',
    a: 'It is an intelligent control plane that decouples your editorial workspace from backend execution engines like n8n, Zapier, Albato, and Make. Instead of hand-wiring brittle webhook graphs, the Broker manages job dispatch, error isolation, retries, and AES-256 encrypted credentials in one place.',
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
    a: 'The Broker isolates the fault to the affected destination while completing delivery on the remaining platforms. It immediately surfaces a root-cause diagnostic (such as an expired OAuth token or an n8n/Zapier/Albato node error) alongside a one-click reconnect action.',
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
    a: 'هو طبقة قيادة برمجية تفصل بين واجهة الاستخدام وبين محركات التنفيذ الخلفية مثل n8n وZapier وAlbato وMake. بدل بناء التدفقات المعقّدة يدويًا، يدير السمسار تشغيل المهام، مراقبة الأخطاء، وتخزين المفاتيح المشفّرة في مكان واحد.',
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
    a: 'يعزل السمسار الخطأ في المنصة المتأثرة فقط ويكمل النشر على بقية المنصات، ثم يعرض تشخيصًا فوريًا للسبب (مثل انتهاء صلاحية رمز OAuth أو خطأ في عقدة n8n/Zapier/Albato) مع زر إصلاح مباشر.',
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

export function getSiteContent(locale: Locale = 'en') {
  const isAr = locale === 'ar';
  return {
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
