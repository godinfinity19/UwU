import { engineNamesIn, joinNames } from '@/lib/engines/names';
import {
  ENGINE_ORDER,
  ENGINE_REGISTRY,
  SURFACE_ORDER,
  isEngineId,
  stateOf,
  type RegistryItemId,
  type SurfaceId,
} from '@/lib/engines/registry';
import type { Locale } from '@/lib/i18n';
import { TEMPLATE_ORDER, TEMPLATE_REGISTRY, type TemplateEntry, type TemplateId } from '@/lib/templates/catalog';
import type { RunStatus } from '@/lib/workspace/types';

/**
 * ── The public site's own copy ───────────────────────────────────────────────
 *
 * What lives here is what only the site says: the pitch, section heads, the FAQ,
 * the footer. What the PRODUCT calls things — template names, engine blurbs, run
 * statuses, plan names, the "Soon" word — is read from `lib/messages.ts` through
 * `useT()`, so a customer never meets one name on the site and another in the
 * dashboard. Whether anything exists is read from `lib/engines/registry` and
 * `lib/templates/catalog` (ADR-058); every sentence that names engines is
 * composed from the registry through `lib/engines/names`, so flipping an engine
 * to built rewrites the prose in the same commit — Make's did (ADR-065).
 *
 * Two complete voices (ADR-057) behind one type — `SiteCopy` — so a sentence
 * that exists in English exists in Arabic, by the compiler.
 */

export const SITE_URLS = {
  signup: 'https://dashboard.uwumat9.com/signup',
  login: 'https://dashboard.uwumat9.com/login',
  contact: '/contact',
  email: 'Support@UwUMat9.com',
} as const;

/** The company behind the product — the footer's line and the structured data's `legalName`. */
export const LEGAL_NAME = 'UwU Technologies LLC';

/* ── composing engine names ─────────────────────────────────────────────── */

const builtNames = (locale: Locale): string => joinNames(engineNamesIn('built'), locale);
const builtOrNames = (locale: Locale): string => joinNames(engineNamesIn('built'), locale, 'or');
const soonNames = (locale: Locale): string => joinNames(engineNamesIn('soon'), locale);

/* ── names of registry items ────────────────────────────────────────────── */

/** An engine's name is a brand and lives in the registry; a surface's is copy. */
const SURFACE_NAMES: Record<Locale, Record<SurfaceId, string>> = {
  en: {
    managedServers: 'Managed servers',
    storage: 'Workflow file storage',
    cloudSlots: 'Capability slots',
    webhookApi: 'Webhook API',
    aiBuilder: 'AI workflow builder',
    selfHealing: 'Self-healing runs',
  },
  ar: {
    managedServers: 'خوادم مُدارة',
    storage: 'تخزين ملفات المسارات',
    cloudSlots: 'فتحات القدرات',
    webhookApi: 'واجهة Webhook',
    aiBuilder: 'بناء المسارات بالذكاء الاصطناعي',
    selfHealing: 'تشغيلات ذاتية الإصلاح',
  },
};

export function registryItemName(id: RegistryItemId, locale: Locale): string {
  return isEngineId(id) ? ENGINE_REGISTRY[id].name : SURFACE_NAMES[locale][id];
}

/* ── the shape ──────────────────────────────────────────────────────────── */

/**
 * What a capability tile stands on. A registry item carries its own built/soon
 * state; a `fact` is something the code does today that has no registry row
 * (encryption, roles) — it can only ever render as built, so there is no field
 * a copywriter could set to `built` by hand.
 */
export type CapabilityRef = { kind: 'registry'; id: RegistryItemId } | { kind: 'fact' };

export const CAPABILITY_IDS = ['honesty', 'sealed', 'payloads', 'roles', 'servers', 'slots'] as const;
export type CapabilityId = (typeof CAPABILITY_IDS)[number];

/** The console in the hero is a fixture: product atoms, invented rows, nothing live. */
export type ConsoleRow = { template: TemplateId; status: Extract<RunStatus, 'succeeded' | 'running' | 'failed'>; when: string };

export type Faq = { q: string; a: string };

/** The FAQ page's topics beyond the landing's five (which open the page as "Getting started"). */
export const FAQ_GROUPS = ['security', 'engines', 'billing'] as const;
export type FaqGroup = (typeof FAQ_GROUPS)[number];

export type SiteCopy = {
  nav: readonly { label: string; href: string }[];
  signIn: string;
  startFree: string;
  seeHow: string;
  built: string;
  hero: { eyebrow: string; title: readonly [string, string]; lede: string; proof: readonly string[] };
  console: { org: string; setup: string; rows: readonly ConsoleRow[]; sealed: string; synced: string };
  engines: { eyebrow: string; title: string; lede: string; surfaces: string };
  steps: { eyebrow: string; title: string; bodies: readonly [string, string, string] };
  capabilities: { eyebrow: string; title: string; lede: string; items: Record<CapabilityId, { ref: CapabilityRef; title: string; body: string }> };
  templates: { eyebrow: string; title: string; lede: string; custom: readonly [string, string, string] };
  servers: { eyebrow: string; title: string; card: readonly string[] };
  pricing: { eyebrow: string; title: string; lede: string; notLive: string; announced: string; rows: Record<PlanId, readonly string[]> };
  faq: {
    eyebrow: string;
    title: string;
    more: string;
    /** the landing's five — and the FAQ page's first group */
    start: string;
    items: readonly Faq[];
    groups: Record<FaqGroup, { title: string; items: readonly Faq[] }>;
  };
  cta: { title: string; lede: string };
  footer: { blurb: string; cols: readonly { title: string; links: readonly { label: string; href: string }[] }[]; rights: string };
};

/** The planned ladder — names and one-liners come from `bill.plan.*` in the message table. */
export const PLAN_ORDER = ['starter', 'business', 'scale'] as const;
export type PlanId = (typeof PLAN_ORDER)[number];
/** Only the free tier is live. Everything else is a plan, and is labelled one. */
export const LIVE_PLAN: PlanId = 'starter';

const HREF = { engines: '/#engines', how: '/#how', workflows: '/#workflows', servers: '/#servers', pricing: '/pricing', faq: '/faq' } as const;

const EN: SiteCopy = {
  nav: [
    { label: 'Engines', href: HREF.engines },
    { label: 'How it works', href: HREF.how },
    { label: 'Workflows', href: HREF.workflows },
    { label: 'Servers', href: HREF.servers },
    { label: 'Pricing', href: HREF.pricing },
  ],
  signIn: 'Sign in',
  startFree: 'Start free',
  seeHow: 'See how it works',
  built: 'Built',
  hero: {
    eyebrow: 'The automation control plane',
    title: ['Connect an engine.', 'Install a workflow. Watch it run.'],
    lede: `UwUMat9 connects the automation engine you already run — ${builtNames('en')} today, ${soonNames('en')} as their adapters land — installs the workflow your business needs, asks for exactly the permissions it takes, and shows you a simple panel while it runs. No nodes. No HTTP. No APIs to learn.`,
    proof: ['Keys sealed with AES-256-GCM', 'Runs synced without their data', 'An honest “Soon” on everything unbuilt'],
  },
  console: {
    org: 'Nile Street Bakery',
    setup: 'Setup',
    rows: [
      { template: 'order-confirmation', status: 'succeeded', when: '2 min ago' },
      { template: 'lead-capture', status: 'running', when: 'now' },
      { template: 'daily-report', status: 'succeeded', when: '06:00' },
      { template: 'appointment-reminders', status: 'failed', when: 'yesterday' },
    ],
    sealed: 'Key sealed · AES-256-GCM',
    synced: 'Synced · no payloads',
  },
  engines: {
    eyebrow: 'Engines',
    title: 'Your engine, not ours.',
    lede: 'Workflows run on an engine you own or rent — we install, configure and watch them there. One adapter per engine behind one port, so your workspace never changes when the engine does.',
    surfaces: 'Control plane',
  },
  steps: {
    eyebrow: 'How it works',
    title: 'Three steps, in the order you would guess.',
    bodies: [
      'Paste the address and an API key. We test it on the spot, seal the key, and never send it anywhere else.',
      'Pick a template from the catalogue, or describe what you need and we build it with you. You grant only the permissions it takes.',
      'Every run syncs with its status and timing. What flowed through it stays on your engine — we never copy the data.',
    ],
  },
  capabilities: {
    eyebrow: 'What you get',
    title: 'Built for people who run a business, not a server.',
    lede: 'Every tile says whether it is built today. The product and this page read the same registry, so they cannot disagree.',
    items: {
      honesty: { ref: { kind: 'fact' }, title: 'Honest status, everywhere', body: 'Anything not built is shown, locked and labelled Soon — on this page and inside the product.' },
      sealed: { ref: { kind: 'fact' }, title: 'Sealed credentials', body: 'Engine keys are encrypted with AES-256-GCM before they are stored, and rotated without downtime.' },
      payloads: { ref: { kind: 'fact' }, title: 'Runs without the data', body: 'We sync status, timing and names. Payloads — and whatever secrets they carry — never leave your engine.' },
      roles: { ref: { kind: 'fact' }, title: 'Workspaces and roles', body: 'Owner, admin, member, viewer. Every action is checked on the server, never only hidden in the interface.' },
      servers: { ref: { kind: 'registry', id: 'managedServers' }, title: 'Managed servers', body: 'A server you own, bought through us, with the engine installed and kept healthy by our platform.' },
      slots: { ref: { kind: 'registry', id: 'cloudSlots' }, title: 'Capability slots', body: 'Connect Google, Microsoft, Meta or your store once; every workflow that needs them asks for the exact scope.' },
    },
  },
  templates: {
    eyebrow: 'Workflows',
    title: 'A catalogue that says what is ready.',
    lede: 'The first templates are being built. Until a card loses its lock, tell us what you need — we design it, install it on your engine and hand you a simple panel for it.',
    custom: ['Describe the job', 'We build it with you', 'Installed on your engine'],
  },
  servers: {
    eyebrow: 'Managed servers',
    title: 'Your own server, run by us.',
    card: ['Owned by you', 'n8n installed', 'Nightly backups', 'Updates applied'],
  },
  pricing: {
    eyebrow: 'Pricing',
    title: 'Free while we launch. Plans when they are real.',
    lede: 'No card is taken anywhere on this site. The tiers below are the plan — the only live one is free.',
    notLive: 'Not live yet',
    announced: 'Price to be announced',
    rows: {
      starter: [`Connect your own ${builtOrNames('en')}`, 'The workflow catalogue as it ships', 'Run history synced from your engine', 'Email support'],
      business: ['A server you own, run by us', 'n8n installed, updated, backed up', 'Custom workflows built with you', 'Priority support'],
      scale: ['Several managed servers', 'Several workspaces and teams', 'A named automation engineer', 'Custom agreements'],
    },
  },
  faq: {
    eyebrow: 'FAQ',
    title: 'Direct answers before you sign up.',
    more: 'All questions',
    start: 'Getting started',
    items: [
      { q: `Do I need to understand ${builtOrNames('en')}?`, a: 'No. You connect your engine once — where it lives and a key — and after that you pick workflows and read a status. If you do know it well, nothing is hidden from you: the engine stays yours.' },
      { q: 'What do you store?', a: 'Your engine’s address and a sealed API key, the workflows we installed, and run metadata: status, start, end, name. Not the data that flowed through a run.' },
      { q: 'Which engines work today?', a: `Built today: ${builtNames('en')}. On the roadmap, shown locked with a Soon badge until their adapters ship: ${soonNames('en')}.` },
      { q: 'Can you run the engine for me?', a: 'That is the managed server: bought through us, owned by you, administered by our platform. Provisioning is not automated yet — talk to us and we set it up together.' },
      { q: 'What does it cost?', a: 'Nothing during launch. Paid plans are shown so you can plan around them, and are marked not live until they are.' },
    ],
    groups: {
      security: {
        title: 'Security and your data',
        items: [
          { q: 'How is my engine’s API key protected?', a: 'It is encrypted with AES-256-GCM before it is stored, decrypted only on our server at the moment a request is made, and sent only to the host you entered. The key that seals it can be rotated from Settings without downtime.' },
          { q: 'Can someone point UwUMat9 at a private address?', a: 'No. Before an engine address is saved or called, the server resolves it and refuses anything private, internal or local, and it never follows a redirect to another host.' },
          { q: 'Do you see the data my workflows process?', a: 'No. We read run status, timing and the workflow’s name. The execution data — the orders, messages and records that flowed through a run — is never requested, so it never leaves your engine.' },
          { q: 'Who in my team can do what?', a: 'Four roles: owner, admin, member and viewer. Connecting or removing an engine is an owner or admin action, syncing runs is open to members, and viewers read. Every rule is checked on the server, not only hidden in the interface.' },
          { q: 'How do I delete my data?', a: 'Removing a connection deletes its sealed key, its installed workflows and its synced runs from UwUMat9 at once — nothing on the engine is touched. To delete your whole account, write to Support@UwUMat9.com or follow the data deletion page.' },
        ],
      },
      engines: {
        title: 'Engines and workflows',
        items: [
          { q: 'What happens to workflows I built myself?', a: 'Nothing — they keep running on your engine. Their runs sync next to the ones we installed, marked as yours, so the run history shows everything the engine did.' },
          { q: 'What if my engine is unreachable?', a: 'The connection shows the engine’s own answer — unreachable, key rejected, or an error status — and the run history keeps what it already had. Fix the cause and test the connection again from the Engines page.' },
          { q: `When will ${soonNames('en')} work?`, a: 'They are on the roadmap and shown locked until their adapters ship. We do not publish dates for them; the badge flips the day the code exists — as it did for Make.' },
          { q: 'Can you build a workflow that is not in the catalogue?', a: 'Yes. Describe the job in plain words and we design the workflow with you, install it on your engine, and you watch it run from the same workspace.' },
        ],
      },
      billing: {
        title: 'Plans and billing',
        items: [
          { q: 'Do you take a card to start?', a: 'No. No card is taken anywhere on the site or in the workspace. Everything is free during the launch period.' },
          { q: 'When will paid plans start?', a: 'Prices will be published on this site before any plan is sold. Until then the Business and Scale tiers are marked not live.' },
          { q: 'How is a managed server paid for?', a: 'A server is sold through us and billed in your name, and you own it. Provisioning is not automated yet, so today it is arranged with you directly — talk to us.' },
        ],
      },
    },
  },
  cta: { title: 'Ready to hand the plumbing to someone?', lede: 'Start free with your own engine, or talk to us about a server we run for you.' },
  footer: {
    blurb: 'Engines connected, workflows installed, runs watched — with honest status on everything that is not built yet.',
    cols: [
      { title: 'Product', links: [{ label: 'Engines', href: HREF.engines }, { label: 'Workflows', href: HREF.workflows }, { label: 'Managed servers', href: HREF.servers }, { label: 'Pricing', href: HREF.pricing }, { label: 'Features', href: '/features' }] },
      { title: 'Company', links: [{ label: 'About', href: '/about' }, { label: 'Partners', href: '/partners' }, { label: 'Careers', href: '/careers' }, { label: 'Contact', href: '/contact' }, { label: 'FAQ', href: HREF.faq }] },
      { title: 'Legal', links: [{ label: 'Terms', href: '/terms' }, { label: 'Privacy', href: '/privacy' }, { label: 'Acceptable use', href: '/aup' }, { label: 'Data deletion', href: '/data-deletion' }] },
    ],
    rights: `© 2026 ${LEGAL_NAME}`,
  },
};

const AR: SiteCopy = {
  nav: [
    { label: 'المحرّكات', href: HREF.engines },
    { label: 'كيف يعمل', href: HREF.how },
    { label: 'مسارات العمل', href: HREF.workflows },
    { label: 'الخوادم', href: HREF.servers },
    { label: 'الأسعار', href: HREF.pricing },
  ],
  signIn: 'تسجيل الدخول',
  startFree: 'ابدأ مجانًا',
  seeHow: 'شاهد كيف يعمل',
  built: 'مبنيّ',
  hero: {
    eyebrow: 'طبقة التحكم في الأتمتة',
    title: ['اربط محرّكًا.', 'ثبّت مسار عمل. وراقبه يعمل.'],
    lede: `UwUMat9 يربط محرّك الأتمتة الذي تشغّله بالفعل — ${builtNames('ar')} اليوم، و${soonNames('ar')} حين تصل موصّلاتها — ويثبّت مسار العمل الذي يحتاجه عملك، ويطلب الصلاحيات التي يتطلّبها بالضبط، ويعرض لك لوحة بسيطة وهو يعمل. بلا عُقد. بلا بروتوكولات. بلا واجهات برمجة تتعلّمها.`,
    proof: ['مفاتيح مختومة بـ AES-256-GCM', 'تشغيلات تُزامَن بلا بياناتها', 'شارة «قريبًا» صادقة على كل ما لم يُبنَ'],
  },
  console: {
    org: 'مخبز شارع النيل',
    setup: 'الإعداد',
    rows: [
      { template: 'order-confirmation', status: 'succeeded', when: 'قبل دقيقتين' },
      { template: 'lead-capture', status: 'running', when: 'الآن' },
      { template: 'daily-report', status: 'succeeded', when: '06:00' },
      { template: 'appointment-reminders', status: 'failed', when: 'أمس' },
    ],
    sealed: 'المفتاح مختوم · AES-256-GCM',
    synced: 'مُزامَن · بلا حمولات',
  },
  engines: {
    eyebrow: 'المحرّكات',
    title: 'محرّكك أنت، لا محرّكنا.',
    lede: 'مسارات العمل تعمل على محرّك تملكه أو تستأجره — نحن نثبّتها ونضبطها ونراقبها هناك. موصّل لكل محرّك خلف منفذ واحد، فمساحة عملك لا تتغيّر حين يتغيّر المحرّك.',
    surfaces: 'طبقة التحكم',
  },
  steps: {
    eyebrow: 'كيف يعمل',
    title: 'ثلاث خطوات، بالترتيب الذي تتوقّعه.',
    bodies: [
      'الصق العنوان ومفتاح API. نختبره فورًا، ونختم المفتاح، ولا نرسله لأي مكان آخر.',
      'اختر قالبًا من الكتالوج، أو اشرح ما تحتاجه ونبنيه معك. تمنح فقط الصلاحيات التي يتطلّبها.',
      'كل تشغيل يُزامَن بحالته وتوقيته. ما مرّ من خلاله يبقى على محرّكك — لا ننسخ البيانات أبدًا.',
    ],
  },
  capabilities: {
    eyebrow: 'ماذا تحصل عليه',
    title: 'مبنيّ لمن يدير عملًا، لا خادمًا.',
    lede: 'كل بطاقة تقول إن كانت مبنيّة اليوم. المنتج وهذه الصفحة يقرآن السجل نفسه، فلا يمكن أن يختلفا.',
    items: {
      honesty: { ref: { kind: 'fact' }, title: 'حالة صادقة في كل مكان', body: 'كل ما لم يُبنَ يُعرض مقفلًا بشارة «قريبًا» — في هذه الصفحة وداخل المنتج.' },
      sealed: { ref: { kind: 'fact' }, title: 'اعتمادات مختومة', body: 'مفاتيح المحرّكات تُشفَّر بـ AES-256-GCM قبل حفظها، وتُدوَّر بلا توقّف.' },
      payloads: { ref: { kind: 'fact' }, title: 'تشغيلات بلا بيانات', body: 'نزامن الحالة والتوقيت والأسماء. الحمولات — وما تحمله من أسرار — لا تغادر محرّكك.' },
      roles: { ref: { kind: 'fact' }, title: 'مساحات عمل وأدوار', body: 'مالك، مدير، عضو، مشاهد. كل فعل يُفحص على الخادم، لا يُخفى في الواجهة فحسب.' },
      servers: { ref: { kind: 'registry', id: 'managedServers' }, title: 'خوادم مُدارة', body: 'خادم تملكه أنت، يُشترى عبرنا، عليه المحرّك مثبَّت وتحافظ منصّتنا على صحته.' },
      slots: { ref: { kind: 'registry', id: 'cloudSlots' }, title: 'فتحات القدرات', body: 'اربط Google أو Microsoft أو Meta أو متجرك مرة واحدة؛ وكل مسار يحتاجها يطلب النطاق بالضبط.' },
    },
  },
  templates: {
    eyebrow: 'مسارات العمل',
    title: 'كتالوج يقول ما هو جاهز.',
    lede: 'القوالب الأولى قيد البناء. حتى تفقد بطاقة قفلها، أخبرنا بما تحتاجه — نصمّمه، ونثبّته على محرّكك، ونسلّمك لوحة بسيطة له.',
    custom: ['اشرح المهمة', 'نبنيه معك', 'يُثبَّت على محرّكك'],
  },
  servers: {
    eyebrow: 'الخوادم المُدارة',
    title: 'خادمك أنت، وندير نحن تشغيله.',
    card: ['ملكك أنت', 'n8n مثبَّت', 'نسخ احتياطي ليلي', 'التحديثات مطبَّقة'],
  },
  pricing: {
    eyebrow: 'الأسعار',
    title: 'مجاني ونحن نُطلق. والخطط حين تصبح حقيقية.',
    lede: 'لا تُؤخذ بطاقة في أي مكان من هذا الموقع. المستويات أدناه هي الخطة — والمفعّل منها المجاني فقط.',
    notLive: 'غير متاح بعد',
    announced: 'السعر يُعلن لاحقًا',
    rows: {
      starter: [`اربط حسابك على ${builtOrNames('ar')}`, 'كتالوج مسارات العمل كلما صدر', 'سجل تشغيلات مزامَن من محرّكك', 'دعم عبر البريد'],
      business: ['خادم تملكه أنت وندير نحن تشغيله', 'n8n مثبَّت ومحدَّث ومنسوخ احتياطيًا', 'مسارات عمل مخصّصة نبنيها معك', 'دعم ذو أولوية'],
      scale: ['عدة خوادم مُدارة', 'عدة مساحات عمل وفرق', 'مهندس أتمتة مخصّص', 'اتفاقيات مخصّصة'],
    },
  },
  faq: {
    eyebrow: 'الأسئلة الشائعة',
    title: 'إجابات مباشرة قبل أن تسجّل.',
    more: 'كل الأسئلة',
    start: 'البداية',
    items: [
      { q: `هل أحتاج أن أفهم ${builtOrNames('ar')}؟`, a: 'لا. تربط محرّكك مرة واحدة — مكانه ومفتاحًا — وبعدها تختار مسارات وتقرأ حالة. وإن كنت تعرفه جيدًا فلا شيء مخفيّ عنك: المحرّك يبقى ملكك.' },
      { q: 'ماذا تخزّنون؟', a: 'عنوان محرّكك ومفتاح API مختومًا، ومسارات العمل التي ثبّتناها، وبيانات التشغيل الوصفية: الحالة والبداية والنهاية والاسم. لا البيانات التي مرّت في التشغيل.' },
      { q: 'أي المحرّكات يعمل اليوم؟', a: `المبنيّ اليوم: ${builtNames('ar')}. وعلى خارطة الطريق، معروضة مقفلة بشارة «قريبًا» حتى تصدر موصّلاتها: ${soonNames('ar')}.` },
      { q: 'هل تشغّلون المحرّك بدلًا مني؟', a: 'هذا هو الخادم المُدار: يُشترى عبرنا، تملكه أنت، وتديره منصّتنا. التجهيز غير مؤتمت بعد — تواصل معنا ونجهّزه معًا.' },
      { q: 'كم التكلفة؟', a: 'لا شيء خلال الإطلاق. الخطط المدفوعة معروضة لتخطّط حولها، وموسومة «غير متاح بعد» حتى تصبح كذلك.' },
    ],
    groups: {
      security: {
        title: 'الأمان وبياناتك',
        items: [
          { q: 'كيف يُحمى مفتاح API الخاص بمحرّكي؟', a: 'يُشفَّر بـ AES-256-GCM قبل حفظه، ولا يُفكّ إلا على خادمنا لحظة إرسال الطلب، ولا يُرسل إلا إلى المضيف الذي أدخلته. ومفتاح الختم نفسه يمكن تدويره من الإعدادات بلا توقّف.' },
          { q: 'هل يمكن توجيه UwUMat9 إلى عنوان داخلي؟', a: 'لا. قبل حفظ عنوان المحرّك أو الاتصال به، يحلّ الخادم العنوان ويرفض أي عنوان خاص أو داخلي أو محلي، ولا يتبع أبدًا تحويلًا إلى مضيف آخر.' },
          { q: 'هل ترون البيانات التي تعالجها مساراتي؟', a: 'لا. نقرأ حالة التشغيل وتوقيته واسم المسار. بيانات التنفيذ — الطلبات والرسائل والسجلات التي مرّت في التشغيل — لا نطلبها أبدًا، فلا تغادر محرّكك.' },
          { q: 'من في فريقي يستطيع فعل ماذا؟', a: 'أربعة أدوار: مالك، ومدير، وعضو، ومشاهد. ربط محرّك أو إزالته من صلاحيات المالك أو المدير، ومزامنة التشغيلات متاحة للأعضاء، والمشاهد يقرأ فقط. وكل قاعدة تُفحص على الخادم، لا تُخفى في الواجهة فحسب.' },
          { q: 'كيف أحذف بياناتي؟', a: 'إزالة اتصال تحذف مفتاحه المختوم ومساراته المثبّتة وتشغيلاته المزامَنة من UwUMat9 فورًا — دون المساس بأي شيء على المحرّك. ولحذف حسابك بالكامل راسل Support@UwUMat9.com أو اتّبع صفحة حذف البيانات.' },
        ],
      },
      engines: {
        title: 'المحرّكات ومسارات العمل',
        items: [
          { q: 'ماذا يحدث للمسارات التي بنيتها بنفسي؟', a: 'لا شيء — تستمر في العمل على محرّكك. وتُزامَن تشغيلاتها بجوار ما ثبّتناه نحن، موسومة بأنها لك، فيعرض سجل التشغيلات كل ما فعله المحرّك.' },
          { q: 'ماذا لو تعذّر الوصول إلى محرّكي؟', a: 'يعرض الاتصال إجابة المحرّك نفسه — تعذّر الوصول، أو رُفض المفتاح، أو حالة خطأ — ويحتفظ سجل التشغيلات بما لديه. أصلح السبب ثم اختبر الاتصال مجددًا من صفحة المحرّكات.' },
          { q: `متى يعمل ${soonNames('ar')}؟`, a: 'هي على خارطة الطريق وتُعرض مقفلة حتى تصدر موصّلاتها. لا ننشر لها مواعيد؛ تنقلب الشارة يوم يوجد الكود — كما حدث مع Make.' },
          { q: 'هل تبنون مسارًا غير موجود في الكتالوج؟', a: 'نعم. اشرح المهمة بكلمات بسيطة ونصمّم المسار معك، ونثبّته على محرّكك، وتراقبه يعمل من مساحة العمل نفسها.' },
        ],
      },
      billing: {
        title: 'الخطط والفوترة',
        items: [
          { q: 'هل تأخذون بطاقة للبدء؟', a: 'لا. لا تُؤخذ بطاقة في أي مكان من الموقع أو مساحة العمل. كل شيء مجاني خلال فترة الإطلاق.' },
          { q: 'متى تبدأ الخطط المدفوعة؟', a: 'ستُنشر الأسعار على هذا الموقع قبل بيع أي خطة. وحتى ذلك الحين تبقى مستويات الأعمال والتوسّع موسومة «غير متاح بعد».' },
          { q: 'كيف يُدفع ثمن الخادم المُدار؟', a: 'الخادم يُباع عبرنا ويُفوتَر باسمك، وتملكه أنت. التجهيز غير مؤتمت بعد، لذلك يُرتَّب اليوم معك مباشرة — تواصل معنا.' },
        ],
      },
    },
  },
  cta: { title: 'جاهز تسلّم السباكة لأحد؟', lede: 'ابدأ مجانًا بمحرّكك الخاص، أو تواصل معنا بشأن خادم نديره لك.' },
  footer: {
    blurb: 'محرّكات مربوطة، ومسارات مثبّتة، وتشغيلات مُراقَبة — بحالة صادقة لكل ما لم يُبنَ بعد.',
    cols: [
      { title: 'المنتج', links: [{ label: 'المحرّكات', href: HREF.engines }, { label: 'مسارات العمل', href: HREF.workflows }, { label: 'الخوادم المُدارة', href: HREF.servers }, { label: 'الأسعار', href: HREF.pricing }, { label: 'المزايا', href: '/features' }] },
      { title: 'الشركة', links: [{ label: 'من نحن', href: '/about' }, { label: 'الشركاء', href: '/partners' }, { label: 'الوظائف', href: '/careers' }, { label: 'تواصل', href: '/contact' }, { label: 'الأسئلة', href: HREF.faq }] },
      { title: 'قانوني', links: [{ label: 'الشروط', href: '/terms' }, { label: 'الخصوصية', href: '/privacy' }, { label: 'الاستخدام المقبول', href: '/aup' }, { label: 'حذف البيانات', href: '/data-deletion' }] },
    ],
    rights: `© ٢٠٢٦ ${LEGAL_NAME}`,
  },
};

const COPY: Record<Locale, SiteCopy> = { en: EN, ar: AR };

export function siteCopy(locale: Locale): SiteCopy {
  return COPY[locale];
}

export type FaqSection = { readonly id: 'start' | FaqGroup; readonly title: string; readonly items: readonly Faq[] };

/**
 * The FAQ page, in order: the landing's five as "Getting started", then each
 * topic. The page renders it and its structured data describes it — one list,
 * so the answers a search engine reads are the answers on the page.
 */
export function faqSections(locale: Locale): readonly FaqSection[] {
  const { faq } = COPY[locale];
  return [{ id: 'start', title: faq.start, items: faq.items }, ...FAQ_GROUPS.map((id) => ({ id, ...faq.groups[id] }))];
}

/* ── metadata (English: the apex is indexed in its primary language) ───── */

export const SITE_META = {
  title: 'UwUMat9 — The automation control plane',
  description: `Connect the automation engine you run (${builtNames('en')} today; ${soonNames('en')} soon), install a workflow, and watch it run — with honest status on everything that is not built yet.`,
  ogDescription: 'Connect an engine. Install a workflow. Watch it run.',
} as const;

/* ── the registry views the landing walks, in order ─────────────────────── */

export const SITE_ENGINES = ENGINE_ORDER.map((id) => ({ id, name: ENGINE_REGISTRY[id].name, state: stateOf(id) }));
export const SITE_SURFACES = SURFACE_ORDER.map((id) => ({ id, state: stateOf(id) }));
/** widened to the contract type, so a literal `'soon'` can still be compared with `'built'` */
export const SITE_TEMPLATES: readonly TemplateEntry[] = TEMPLATE_ORDER.map((id) => TEMPLATE_REGISTRY[id]);
