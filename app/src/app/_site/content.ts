import { engineNamesIn, joinNames } from '@/lib/engines/names';
import {
  ENGINE_ORDER,
  ENGINE_REGISTRY,
  SURFACE_ORDER,
  isEngineId,
  stateOf,
  type BuiltEngineId,
  type RegistryItemId,
  type SurfaceId,
} from '@/lib/engines/registry';
import type { Locale } from '@/lib/i18n';
import type { SitePath } from '@/lib/seo/crawlers';
import { TEMPLATE_ORDER, TEMPLATE_REGISTRY, type TemplateEntry } from '@/lib/templates/catalog';
import type { RunStatus } from '@/lib/workspace/types';

import type { PartnerCategory, Standing } from './partners';

/**
 * ── The public site's own copy ───────────────────────────────────────────────
 *
 * What lives here is what only the site says: the pitch, the landing's
 * sections, the navigation and the footer. What the PRODUCT calls things —
 * template names, engine blurbs, run statuses, plan names, the "Soon" word — is
 * read from `lib/messages.ts` through `useT()`, so a customer never meets one
 * name on the site and another in the dashboard. Whether anything exists is read
 * from `lib/engines/registry` and `lib/templates/catalog` (ADR-058); every
 * sentence that names engines is composed from the registry through
 * `lib/engines/names`, so flipping an engine to built rewrites the prose in the
 * same commit.
 *
 * Two complete voices (ADR-057) behind one type — `SiteCopy` — so a sentence
 * that exists in English exists in Arabic, by the compiler. The FAQ lives in
 * `faq.ts`; a page's own words live beside the page.
 *
 * Copy rules from the UX skills (ADR-084): no long dashes in sentences, no
 * filler verbs, one concrete claim per line.
 */

/** Sign-up and sign-in are not here: a button asks the deployment where they are (`SiteLinks.tsx`). */
export const SITE_URLS = {
  contact: '/contact',
  email: 'Support@UwUMat9.com',
} as const;

/** The company behind the product — the footer's line and the structured data's `legalName`. */
export const LEGAL_NAME = 'UwU Technologies LLC';

/** An address on the site: a page, or a place on one. Typed, so a link to a page that does not exist does not compile. */
export type SiteHref = SitePath | `${SitePath}#${string}`;

/* ── composing engine names ─────────────────────────────────────────────── */

export const builtNames = (locale: Locale): string => joinNames(engineNamesIn('built'), locale);
export const builtOrNames = (locale: Locale): string => joinNames(engineNamesIn('built'), locale, 'or');
export const soonNames = (locale: Locale): string => joinNames(engineNamesIn('soon'), locale);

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
    helpCenter: 'Help centre',
    discord: 'Discord community',
  },
  ar: {
    managedServers: 'خوادم مُدارة',
    storage: 'تخزين ملفات المسارات',
    cloudSlots: 'فتحات القدرات',
    webhookApi: 'واجهة Webhook',
    aiBuilder: 'بناء المسارات بالذكاء الاصطناعي',
    selfHealing: 'تشغيلات ذاتية الإصلاح',
    helpCenter: 'مركز المساعدة',
    discord: 'مجتمع Discord',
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

/** The first id leads the bento (it gets the large tile); the rest follow in order. */
export const CAPABILITY_IDS = ['payloads', 'sealed', 'honesty', 'roles', 'servers', 'slots'] as const;
export type CapabilityId = (typeof CAPABILITY_IDS)[number];
/** The landing's bento leaves the servers tile out: the block right after it is that tile at full size. */
export const LANDING_CAPABILITY_IDS: readonly CapabilityId[] = CAPABILITY_IDS.filter((id) => id !== 'servers');

export type NavItem = { readonly label: string; readonly href: SiteHref };

/* ── the example workspace ───────────────────────────────────────────────── */

/** An example business on the landing and the product pages — invented, and labelled as an example wherever it is shown. */
export const EXAMPLE_IDS = ['store', 'clinic', 'creator'] as const;
export type ExampleId = (typeof EXAMPLE_IDS)[number];
/** A workflow in an example runs on a built engine: an example never shows a Soon engine working. */
export type ExampleFlow = { readonly name: string; readonly engine: BuiltEngineId; readonly today: number };
export type ExampleRun = { readonly flow: 0 | 1 | 2; readonly status: Extract<RunStatus, 'succeeded' | 'running'>; readonly when: string };
export type ExampleBusiness = {
  readonly tab: string;
  readonly name: string;
  readonly asks: readonly [string, string, string];
  readonly flows: readonly [ExampleFlow, ExampleFlow, ExampleFlow];
  readonly runs: readonly ExampleRun[];
};

export type SiteCopy = {
  nav: readonly NavItem[];
  signIn: string;
  startFree: string;
  seeHow: string;
  built: string;
  /** the side index of the landing's blocks, for a screen reader */
  blocks: { label: string; names: Record<LandingBlock, string> };
  hero: { eyebrow: string; title: readonly [string, string]; lede: string; legend: string };
  engines: {
    eyebrow: string;
    title: string;
    lede: string;
    surfaces: string;
    /** what the panel does with a built engine today, in each built engine's card */
    today: { title: string; items: readonly [string, string, string, string] };
    more: string;
  };
  how: { eyebrow: string; title: string; bodies: readonly [string, string, string]; more: string };
  example: {
    label: string;
    note: string;
    tabs: string;
    asked: string;
    running: string;
    today: string;
    recent: string;
    healthy: string;
    you: string;
    we: string;
    businesses: Record<ExampleId, ExampleBusiness>;
  };
  capabilities: {
    eyebrow: string;
    title: string;
    lede: string;
    more: string;
    /** the lead tile's picture: what crosses from the engine to the panel, and what stays */
    flow: { engine: string; panel: string; crosses: string; stays: string; crossing: readonly [string, string, string]; staying: readonly [string, string, string] };
    items: Record<CapabilityId, { ref: CapabilityRef; title: string; body: string }>;
  };
  templates: { eyebrow: string; title: string; lede: string; custom: readonly [string, string, string]; more: string };
  servers: {
    eyebrow: string;
    title: string;
    lede: string;
    more: string;
    /** how a server starts, either way */
    steps: { title: string; items: readonly [string, string, string] };
    modes: Record<ServerMode, { name: string; title: string; body: string; points: readonly [string, string, string] }>;
  };
  pricing: { eyebrow: string; title: string; lede: string; notLive: string; announced: string; more: string; rows: Record<PlanId, readonly string[]> };
  /** the companies that support us through their startup programs (ADR-123): the landing's block and the page's shared words */
  partners: {
    eyebrow: string;
    title: string;
    lede: string;
    more: string;
    /** the grants that ask for attribution, and the other programs */
    grants: string;
    others: string;
    categories: Record<PartnerCategory, string>;
    standing: Record<Standing, string>;
    program: string;
    /** said to a screen reader after a partner's link */
    newTab: string;
    footnote: string;
  };
  cta: { title: string; lede: string };
  footer: { blurb: string; cols: readonly { title: string; links: readonly NavItem[] }[]; rights: string };
};

/** The landing's blocks, top to bottom — each one screen on a desktop (ADR-084). */
export const LANDING_BLOCKS = ['hero', 'engines', 'how', 'capabilities', 'workflows', 'servers', 'pricing', 'faq', 'partners', 'start'] as const;
export type LandingBlock = (typeof LANDING_BLOCKS)[number];

/** ADR-080: a server we run for the customer, or n8n the customer installs and lets us into. */
export const SERVER_MODES = ['managed', 'selfManaged'] as const;
export type ServerMode = (typeof SERVER_MODES)[number];

/** The planned ladder — names and one-liners come from `bill.plan.*` in the message table. */
export const PLAN_ORDER = ['starter', 'business', 'scale'] as const;
export type PlanId = (typeof PLAN_ORDER)[number];
/** Only the free tier is live. Everything else is a plan, and is labelled one. */
export const LIVE_PLAN: PlanId = 'starter';

const HREF = {
  product: '/features',
  how: '/how-it-works',
  workflows: '/catalogue',
  servers: '/managed-servers',
  security: '/security',
  pricing: '/pricing',
  faq: '/faq',
  partners: '/partners',
  community: '/community',
  whitepaper: '/whitepaper',
  legal: '/legal',
} as const satisfies Record<string, SiteHref>;

const EN: SiteCopy = {
  nav: [
    { label: 'Product', href: HREF.product },
    { label: 'How it works', href: HREF.how },
    { label: 'Workflows', href: HREF.workflows },
    { label: 'Servers', href: HREF.servers },
    { label: 'Security', href: HREF.security },
    { label: 'Pricing', href: HREF.pricing },
    { label: 'Partners', href: HREF.partners },
  ],
  signIn: 'Sign in',
  startFree: 'Start free',
  seeHow: 'See how it works',
  built: 'Built',
  blocks: {
    label: 'Sections of this page',
    names: {
      hero: 'Control the Eco',
      engines: 'Engines',
      how: 'How it works',
      capabilities: 'What you get',
      workflows: 'Workflows',
      servers: 'Servers',
      pricing: 'Pricing',
      faq: 'Questions',
      partners: 'Partners',
      start: 'Start',
    },
  },
  hero: {
    eyebrow: 'Control the Eco',
    title: ['Your business on autopilot.', 'You keep the controls.'],
    lede: `Describe the job. We build the workflow on ${builtOrNames('en')}, install it where it runs, and give you one clear panel to watch it.`,
    legend: 'Engines in the picture',
  },
  engines: {
    eyebrow: 'Engines',
    title: 'One panel. Every engine you run.',
    lede: `Workflows run on ${builtNames('en')} today, on your own account or, soon, on a server we run for you. Each engine plugs in through its official API, so your panel stays the same when the engine changes.`,
    surfaces: 'Also in the control plane',
    today: {
      title: 'In your panel today',
      items: ['See every workflow on the engine', 'Switch a workflow on or off', 'Open a workflow to see its steps', 'Follow each run, its status and timing'],
    },
    more: 'See the product',
  },
  how: {
    eyebrow: 'How it works',
    title: 'You describe it. We build it. It runs.',
    bodies: [
      `Connect your ${builtOrNames('en')} account with its address and key. We test it, seal the key, and send it nowhere else.`,
      'Pick a workflow from the catalogue, or describe the job in plain words and we build it with you.',
      'Every run reports its status and timing to your panel. The data it carries stays on your engine.',
    ],
    more: 'How it works, step by step',
  },
  example: {
    label: 'Example workspace',
    note: 'Illustrative data',
    tabs: 'Example businesses',
    asked: 'What you asked for',
    running: 'What runs now',
    today: 'today',
    recent: 'Recent runs',
    healthy: 'All workflows healthy',
    you: 'You wrote three sentences.',
    we: 'We built, tested and installed three workflows, and we watch them.',
    businesses: {
      store: {
        tab: 'Online store',
        name: 'Atlas Apparel',
        asks: ['Confirm every new order by message.', 'Tell me when a size runs low.', 'Send me yesterday’s sales at eight every morning.'],
        flows: [
          { name: 'Order confirmation', engine: 'n8n', today: 38 },
          { name: 'Low stock alert', engine: 'make', today: 2 },
          { name: 'Morning sales report', engine: 'n8n', today: 1 },
        ],
        runs: [
          { flow: 0, status: 'running', when: 'now' },
          { flow: 0, status: 'succeeded', when: '2 min ago' },
          { flow: 1, status: 'succeeded', when: '41 min ago' },
          { flow: 2, status: 'succeeded', when: '08:00' },
        ],
      },
      clinic: {
        tab: 'Clinic',
        name: 'Cedar Dental',
        asks: ['Remind patients the day before.', 'Put new bookings in our calendar.', 'Ask for a review after each visit.'],
        flows: [
          { name: 'Appointment reminders', engine: 'n8n', today: 24 },
          { name: 'Booking to calendar', engine: 'make', today: 9 },
          { name: 'Review request', engine: 'n8n', today: 11 },
        ],
        runs: [
          { flow: 1, status: 'running', when: 'now' },
          { flow: 0, status: 'succeeded', when: '6 min ago' },
          { flow: 2, status: 'succeeded', when: '18 min ago' },
          { flow: 0, status: 'succeeded', when: '09:30' },
        ],
      },
      creator: {
        tab: 'Creator',
        name: 'Studio Noor',
        asks: ['Save every new lead from my form.', 'Post the weekly episode everywhere.', 'Send me the week’s numbers on Sunday.'],
        flows: [
          { name: 'Lead capture', engine: 'make', today: 7 },
          { name: 'Episode publishing', engine: 'n8n', today: 1 },
          { name: 'Weekly report', engine: 'n8n', today: 1 },
        ],
        runs: [
          { flow: 0, status: 'succeeded', when: '3 min ago' },
          { flow: 1, status: 'running', when: 'now' },
          { flow: 0, status: 'succeeded', when: '1 hr ago' },
          { flow: 2, status: 'succeeded', when: 'Sun 18:00' },
        ],
      },
    },
  },
  capabilities: {
    eyebrow: 'What you get',
    title: 'Built for people who run a business, not a server.',
    lede: 'Every tile says whether it works today, here and inside the product.',
    more: 'How we keep it safe',
    flow: {
      engine: 'Your engine',
      panel: 'Your panel',
      crosses: 'Crosses to your panel',
      stays: 'Stays on your engine',
      crossing: ['Status', 'Timing', 'Name'],
      staying: ['Orders', 'Messages', 'Records'],
    },
    items: {
      payloads: {
        ref: { kind: 'fact' },
        title: 'Only what you publish leaves your engine',
        body: 'We read whether a run worked, when, and what it was called. The orders, messages and records it carried stay where they are. A clip leaves only when you publish it, and we keep no copy.',
      },
      sealed: { ref: { kind: 'fact' }, title: 'Sealed keys', body: 'Engine keys are encrypted with AES-256-GCM before they are stored, and the key that seals them rotates without downtime.' },
      honesty: { ref: { kind: 'fact' }, title: 'Honest status', body: 'Anything not built is shown, locked and labelled Soon, on this site and inside the product.' },
      roles: { ref: { kind: 'fact' }, title: 'Workspaces and roles', body: 'Owner, admin, member, viewer. Every action is checked on the server, not only hidden in the interface.' },
      servers: { ref: { kind: 'registry', id: 'managedServers' }, title: 'Managed servers', body: 'A server dedicated to your business and run by us, powered by n8n.' },
      slots: { ref: { kind: 'registry', id: 'cloudSlots' }, title: 'Capability slots', body: 'Connect Google, Microsoft, Meta or your store once. Each workflow asks for exactly the access it needs.' },
    },
  },
  templates: {
    eyebrow: 'Workflows',
    title: 'A catalogue that says what is ready.',
    lede: 'The first templates are being built. Until a card loses its lock, tell us the job: we design it, install it on your engine and give you a simple panel for it.',
    custom: ['Describe the job', 'We build it with you', 'Installed on your engine'],
    more: 'All workflows',
  },
  servers: {
    eyebrow: 'Managed servers',
    title: 'Rather not run an engine? We run it for you.',
    lede: 'Two ways to have a server of your own. Either way, we set it up with you.',
    more: 'About managed servers',
    steps: { title: 'How it starts', items: ['Tell us which way suits you', 'We prepare the server with you', 'It joins your panel like any engine'] },
    modes: {
      managed: {
        name: 'Managed',
        title: 'We run it',
        body: 'A server dedicated to your business, on our account. n8n stays closed: you watch health, runs and insights in your panel, and we build the workflows.',
        points: ['Dedicated to you', 'Powered by n8n', 'Updated and backed up'],
      },
      selfManaged: {
        name: 'Self-managed',
        title: 'You run it',
        body: 'Install n8n yourself on a fresh server, from us or anyone, and connect it. You build in the editor, and you can take our access away at any time.',
        points: ['Your server, your editor', 'Connected to your panel', 'Our access is yours to revoke'],
      },
    },
  },
  pricing: {
    eyebrow: 'Pricing',
    title: 'Free while we launch. Plans when they are real.',
    lede: 'No card is taken anywhere on this site. The tiers below are the plan, and only the free one is live.',
    notLive: 'Not live yet',
    announced: 'Price to be announced',
    more: 'Plans and billing questions',
    rows: {
      starter: [`Connect your own ${builtOrNames('en')}`, 'The workflow catalogue as it ships', 'Run history synced from your engine', 'Email support'],
      business: ['A server dedicated to you, run by us', 'Powered by n8n, updated and backed up', 'Custom workflows built with you', 'Priority support'],
      scale: ['Several managed servers', 'Several workspaces and teams', 'A named automation engineer', 'Custom agreements'],
    },
  },
  partners: {
    eyebrow: 'Partners',
    title: 'Built with the support of companies we admire.',
    lede: 'These companies back UwUMat9 through their startup programs. Each one says what it makes and where it stands with the product today.',
    more: 'All partners',
    grants: 'Startup grants',
    others: 'Startup programs',
    categories: { voice: 'Voice', spatial: '3D', ai: 'AI', data: 'Data', support: 'Customer service' },
    standing: { build: 'We build with it', planned: 'Planned', program: 'Program member', inProduct: 'In UwUMat9' },
    program: 'Program',
    newTab: '(opens in a new tab)',
    footnote: 'Every partnership here is non-exclusive. Names, logos and program badges belong to their owners.',
  },
  cta: { title: 'Ready to put your business on autopilot?', lede: 'Start free with your own engine, or talk to us about a server we run for you.' },
  footer: {
    blurb: 'Control the Eco. Engines connected, workflows installed, runs watched, and an honest Soon on everything not built yet.',
    cols: [
      {
        title: 'Product',
        links: [
          { label: 'Product', href: HREF.product },
          { label: 'How it works', href: HREF.how },
          { label: 'Workflows', href: HREF.workflows },
          { label: 'Managed servers', href: HREF.servers },
          { label: 'Pricing', href: HREF.pricing },
        ],
      },
      {
        title: 'Company',
        links: [
          { label: 'About', href: '/about' },
          { label: 'Security', href: HREF.security },
          { label: 'Whitepaper', href: HREF.whitepaper },
          { label: 'Partners', href: '/partners' },
          { label: 'Careers', href: '/careers' },
        ],
      },
      {
        title: 'Support',
        links: [
          { label: 'Support & community', href: HREF.community },
          { label: 'FAQ', href: HREF.faq },
          { label: 'Contact', href: '/contact' },
        ],
      },
      {
        title: 'Legal',
        links: [
          { label: 'Legal centre', href: HREF.legal },
          { label: 'Terms', href: '/terms' },
          { label: 'Privacy', href: '/privacy' },
          { label: 'Cookies', href: '/cookies' },
          { label: 'Refunds', href: '/refunds' },
          { label: 'Acceptable use', href: '/aup' },
          { label: 'Data deletion', href: '/data-deletion' },
        ],
      },
    ],
    rights: `© 2026 ${LEGAL_NAME}`,
  },
};

const AR: SiteCopy = {
  nav: [
    { label: 'المنتج', href: HREF.product },
    { label: 'كيف يعمل', href: HREF.how },
    { label: 'مسارات العمل', href: HREF.workflows },
    { label: 'الخوادم', href: HREF.servers },
    { label: 'الأمان', href: HREF.security },
    { label: 'الأسعار', href: HREF.pricing },
    { label: 'الشركاء', href: HREF.partners },
  ],
  signIn: 'تسجيل الدخول',
  startFree: 'ابدأ مجانًا',
  seeHow: 'شاهد كيف يعمل',
  built: 'مبنيّ',
  blocks: {
    label: 'أقسام هذه الصفحة',
    names: {
      hero: 'تحكّم في منظومتك',
      engines: 'المحرّكات',
      how: 'كيف يعمل',
      capabilities: 'ماذا تحصل عليه',
      workflows: 'مسارات العمل',
      servers: 'الخوادم',
      pricing: 'الأسعار',
      faq: 'الأسئلة',
      partners: 'الشركاء',
      start: 'ابدأ',
    },
  },
  hero: {
    eyebrow: 'تحكّم في منظومتك',
    title: ['عملك على الطيار الآلي.', 'والتحكّم يبقى بيدك.'],
    lede: `اشرح المهمة. نبني مسار العمل على ${builtOrNames('ar')}، ونثبّته حيث يعمل، ونعطيك لوحة واحدة واضحة تراقبه منها.`,
    legend: 'المحرّكات في الصورة',
  },
  engines: {
    eyebrow: 'المحرّكات',
    title: 'لوحة واحدة. لكل محرّك تشغّله.',
    lede: `تعمل مسارات العمل اليوم على ${builtNames('ar')}، على حسابك أنت، أو قريبًا على خادم نديره لك. كل محرّك يتّصل عبر واجهته البرمجية الرسمية، فتبقى لوحتك كما هي حين يتغيّر المحرّك.`,
    surfaces: 'وفي طبقة التحكم أيضًا',
    today: {
      title: 'في لوحتك اليوم',
      items: ['ترى كل مسارات العمل على المحرّك', 'تشغّل أي مسار أو توقفه', 'تفتح أي مسار لترى خطواته', 'تتابع كل تشغيل، حالته وتوقيته'],
    },
    more: 'تعرّف على المنتج',
  },
  how: {
    eyebrow: 'كيف يعمل',
    title: 'تشرحه أنت. نبنيه نحن. ويعمل.',
    bodies: [
      `اربط حسابك على ${builtOrNames('ar')} بعنوانه ومفتاحه. نختبره، ونختم المفتاح، ولا نرسله إلى أي مكان آخر.`,
      'اختر مسار عمل من الكتالوج، أو اشرح المهمة بكلمات بسيطة ونبنيه معك.',
      'كل تشغيل يُبلغ لوحتك بحالته وتوقيته. والبيانات التي يحملها تبقى على محرّكك.',
    ],
    more: 'كيف يعمل، خطوة بخطوة',
  },
  example: {
    label: 'مساحة عمل للتوضيح',
    note: 'بيانات افتراضية',
    tabs: 'أعمال للتوضيح',
    asked: 'ما طلبته',
    running: 'ما يعمل الآن',
    today: 'اليوم',
    recent: 'آخر التشغيلات',
    healthy: 'كل المسارات سليمة',
    you: 'كتبت أنت ثلاث جمل.',
    we: 'وبنينا نحن ثلاثة مسارات واختبرناها وثبّتناها، ونراقبها.',
    businesses: {
      store: {
        tab: 'متجر إلكتروني',
        name: 'أطلس للأزياء',
        asks: ['أكّد كل طلب جديد برسالة.', 'نبّهني حين يقلّ مقاس في المخزون.', 'أرسل لي مبيعات الأمس كل صباح في الثامنة.'],
        flows: [
          { name: 'تأكيد الطلبات', engine: 'n8n', today: 38 },
          { name: 'تنبيه نقص المخزون', engine: 'make', today: 2 },
          { name: 'تقرير المبيعات الصباحي', engine: 'n8n', today: 1 },
        ],
        runs: [
          { flow: 0, status: 'running', when: 'الآن' },
          { flow: 0, status: 'succeeded', when: 'قبل دقيقتين' },
          { flow: 1, status: 'succeeded', when: 'قبل 41 دقيقة' },
          { flow: 2, status: 'succeeded', when: '08:00' },
        ],
      },
      clinic: {
        tab: 'عيادة',
        name: 'عيادة الأرز لطب الأسنان',
        asks: ['ذكّر المرضى قبل الموعد بيوم.', 'أضف الحجوزات الجديدة إلى تقويمنا.', 'اطلب تقييمًا بعد كل زيارة.'],
        flows: [
          { name: 'تذكير المواعيد', engine: 'n8n', today: 24 },
          { name: 'الحجز إلى التقويم', engine: 'make', today: 9 },
          { name: 'طلب التقييم', engine: 'n8n', today: 11 },
        ],
        runs: [
          { flow: 1, status: 'running', when: 'الآن' },
          { flow: 0, status: 'succeeded', when: 'قبل 6 دقائق' },
          { flow: 2, status: 'succeeded', when: 'قبل 18 دقيقة' },
          { flow: 0, status: 'succeeded', when: '09:30' },
        ],
      },
      creator: {
        tab: 'صانع محتوى',
        name: 'استوديو نور',
        asks: ['احفظ كل عميل محتمل يأتي من نموذجي.', 'انشر حلقة الأسبوع في كل مكان.', 'أرسل لي أرقام الأسبوع يوم الأحد.'],
        flows: [
          { name: 'التقاط العملاء المحتملين', engine: 'make', today: 7 },
          { name: 'نشر الحلقات', engine: 'n8n', today: 1 },
          { name: 'التقرير الأسبوعي', engine: 'n8n', today: 1 },
        ],
        runs: [
          { flow: 0, status: 'succeeded', when: 'قبل 3 دقائق' },
          { flow: 1, status: 'running', when: 'الآن' },
          { flow: 0, status: 'succeeded', when: 'قبل ساعة' },
          { flow: 2, status: 'succeeded', when: 'الأحد 18:00' },
        ],
      },
    },
  },
  capabilities: {
    eyebrow: 'ماذا تحصل عليه',
    title: 'مبنيّ لمن يدير عملًا، لا خادمًا.',
    lede: 'كل بطاقة تقول إن كانت تعمل اليوم، هنا وداخل المنتج.',
    more: 'كيف نحميها',
    flow: {
      engine: 'محرّكك',
      panel: 'لوحتك',
      crosses: 'يعبر إلى لوحتك',
      stays: 'يبقى على محرّكك',
      crossing: ['الحالة', 'التوقيت', 'الاسم'],
      staying: ['الطلبات', 'الرسائل', 'السجلات'],
    },
    items: {
      payloads: {
        ref: { kind: 'fact' },
        title: 'لا يغادر محرّكك إلا ما تنشره',
        body: 'نقرأ هل نجح التشغيل، ومتى، وما اسمه. أما الطلبات والرسائل والسجلات التي حملها فتبقى مكانها. والمقطع لا يغادر إلا حين تنشره، ولا نحتفظ بنسخة منه.',
      },
      sealed: { ref: { kind: 'fact' }, title: 'مفاتيح مختومة', body: 'مفاتيح المحرّكات تُشفَّر بـ AES-256-GCM قبل حفظها، ومفتاح الختم نفسه يُدوَّر بلا توقّف.' },
      honesty: { ref: { kind: 'fact' }, title: 'حالة صادقة', body: 'كل ما لم يُبنَ يُعرض مقفلًا بشارة «قريبًا»، في هذا الموقع وداخل المنتج.' },
      roles: { ref: { kind: 'fact' }, title: 'مساحات عمل وأدوار', body: 'مالك، ومدير، وعضو، ومشاهد. كل فعل يُفحص على الخادم، لا يُخفى في الواجهة فحسب.' },
      servers: { ref: { kind: 'registry', id: 'managedServers' }, title: 'خوادم مُدارة', body: 'خادم مخصّص لعملك ونديره نحن، يعمل بـ n8n.' },
      slots: { ref: { kind: 'registry', id: 'cloudSlots' }, title: 'فتحات القدرات', body: 'اربط Google أو Microsoft أو Meta أو متجرك مرة واحدة. وكل مسار يطلب الصلاحية التي يحتاجها بالضبط.' },
    },
  },
  templates: {
    eyebrow: 'مسارات العمل',
    title: 'كتالوج يقول ما هو جاهز.',
    lede: 'القوالب الأولى قيد البناء. وحتى تفقد بطاقة قفلها، أخبرنا بالمهمة: نصمّمها، ونثبّتها على محرّكك، ونعطيك لوحة بسيطة لها.',
    custom: ['اشرح المهمة', 'نبنيه معك', 'يُثبَّت على محرّكك'],
    more: 'كل مسارات العمل',
  },
  servers: {
    eyebrow: 'الخوادم المُدارة',
    title: 'لا تريد تشغيل محرّك؟ نشغّله لك.',
    lede: 'طريقتان لتملك خادمًا خاصًا بعملك، وفي الحالتين نجهّزه معك.',
    more: 'عن الخوادم المُدارة',
    steps: { title: 'كيف نبدأ', items: ['تخبرنا أيّ الطريقتين تناسبك', 'نجهّز الخادم معك', 'ينضمّ إلى لوحتك مثل أي محرّك'] },
    modes: {
      managed: {
        name: 'مُدار',
        title: 'نديره نحن',
        body: 'خادم مخصّص لعملك على حسابنا. يبقى n8n مغلقًا: تراقب الصحة والتشغيلات والمؤشّرات من لوحتك، ونبني نحن المسارات.',
        points: ['مخصّص لك', 'يعمل بـ n8n', 'محدَّث ومنسوخ احتياطيًا'],
      },
      selfManaged: {
        name: 'بإدارتك',
        title: 'تديره أنت',
        body: 'ثبّت n8n بنفسك على خادم جديد، منا أو من أي مزوّد، واربطه. تبني في المحرّر بنفسك، وتستطيع سحب صلاحيتنا في أي وقت.',
        points: ['خادمك ومحرّرك', 'مربوط بلوحتك', 'صلاحيتنا بيدك تسحبها'],
      },
    },
  },
  pricing: {
    eyebrow: 'الأسعار',
    title: 'مجاني ونحن نُطلق. والخطط حين تصبح حقيقية.',
    lede: 'لا تُؤخذ بطاقة في أي مكان من هذا الموقع. المستويات أدناه هي الخطة، والمفعّل منها المجاني فقط.',
    notLive: 'غير متاح بعد',
    announced: 'السعر يُعلن لاحقًا',
    more: 'أسئلة الخطط والفوترة',
    rows: {
      starter: [`اربط حسابك على ${builtOrNames('ar')}`, 'كتالوج مسارات العمل كلما صدر', 'سجل تشغيلات مزامَن من محرّكك', 'دعم عبر البريد'],
      business: ['خادم مخصّص لك ونديره نحن', 'يعمل بـ n8n، محدَّث ومنسوخ احتياطيًا', 'مسارات عمل مخصّصة نبنيها معك', 'دعم ذو أولوية'],
      scale: ['عدة خوادم مُدارة', 'عدة مساحات عمل وفرق', 'مهندس أتمتة مخصّص', 'اتفاقيات مخصّصة'],
    },
  },
  partners: {
    eyebrow: 'الشركاء',
    title: 'نبني بدعم شركات نقدّر عملها.',
    lede: 'تدعم هذه الشركات UwUMat9 ببرامجها للشركات الناشئة. يقول كل منها ماذا تصنع، وأين تقف من المنتج اليوم.',
    more: 'كل الشركاء',
    grants: 'منح الشركات الناشئة',
    others: 'برامج الشركات الناشئة',
    categories: { voice: 'الصوت', spatial: 'ثلاثي الأبعاد', ai: 'الذكاء الاصطناعي', data: 'البيانات', support: 'خدمة العملاء' },
    standing: { build: 'نبني به', planned: 'مخطط', program: 'عضو في البرنامج', inProduct: 'في UwUMat9' },
    program: 'البرنامج',
    newTab: '(يفتح في تبويب جديد)',
    footnote: 'كل الشراكات هنا غير حصرية. الأسماء والشعارات وشارات البرامج ملك أصحابها.',
  },
  cta: { title: 'جاهز تضع عملك على الطيار الآلي؟', lede: 'ابدأ مجانًا بمحرّكك الخاص، أو تواصل معنا بشأن خادم نديره لك.' },
  footer: {
    blurb: 'تحكّم في منظومتك. محرّكات مربوطة، ومسارات مثبّتة، وتشغيلات مُراقَبة، وشارة «قريبًا» صادقة على كل ما لم يُبنَ بعد.',
    cols: [
      {
        title: 'المنتج',
        links: [
          { label: 'المنتج', href: HREF.product },
          { label: 'كيف يعمل', href: HREF.how },
          { label: 'مسارات العمل', href: HREF.workflows },
          { label: 'الخوادم المُدارة', href: HREF.servers },
          { label: 'الأسعار', href: HREF.pricing },
        ],
      },
      {
        title: 'الشركة',
        links: [
          { label: 'من نحن', href: '/about' },
          { label: 'الأمان', href: HREF.security },
          { label: 'الورقة البيضاء', href: HREF.whitepaper },
          { label: 'الشركاء', href: '/partners' },
          { label: 'الوظائف', href: '/careers' },
        ],
      },
      {
        title: 'الدعم',
        links: [
          { label: 'الدعم والمجتمع', href: HREF.community },
          { label: 'الأسئلة الشائعة', href: HREF.faq },
          { label: 'تواصل معنا', href: '/contact' },
        ],
      },
      {
        title: 'قانوني',
        links: [
          { label: 'المركز القانوني', href: HREF.legal },
          { label: 'الشروط', href: '/terms' },
          { label: 'الخصوصية', href: '/privacy' },
          { label: 'ملفات تعريف الارتباط', href: '/cookies' },
          { label: 'الاسترداد', href: '/refunds' },
          { label: 'الاستخدام المقبول', href: '/aup' },
          { label: 'حذف البيانات', href: '/data-deletion' },
        ],
      },
    ],
    rights: `© ٢٠٢٦ ${LEGAL_NAME}`,
  },
};

const COPY: Record<Locale, SiteCopy> = { en: EN, ar: AR };

export function siteCopy(locale: Locale): SiteCopy {
  return COPY[locale];
}

/* ── metadata (English: the apex is indexed in its primary language) ───── */

export const SITE_META = {
  title: 'UwUMat9 — Eco Controller',
  description: `The automation control plane for your business. Describe the job: we build the workflow on ${builtOrNames('en')} (${soonNames('en')} soon), install it, and give you one clear panel.`,
  ogDescription: 'Your business on autopilot. You keep the controls.',
} as const;

/* ── the registry views the site walks, in order ────────────────────────── */

export const SITE_ENGINES = ENGINE_ORDER.map((id) => ({ id, name: ENGINE_REGISTRY[id].name, state: stateOf(id) }));
/** The surfaces of the support and community centre: they are shown on its own page, not among the control plane's. */
export const COMMUNITY_SURFACES = ['helpCenter', 'discord'] as const satisfies readonly SurfaceId[];
const isCommunitySurface = (id: SurfaceId): boolean => (COMMUNITY_SURFACES as readonly SurfaceId[]).includes(id);
export const SITE_SURFACES = SURFACE_ORDER.filter((id) => !isCommunitySurface(id)).map((id) => ({ id, state: stateOf(id) }));
/** widened to the contract type, so a literal `'soon'` can still be compared with `'built'` */
export const SITE_TEMPLATES: readonly TemplateEntry[] = TEMPLATE_ORDER.map((id) => TEMPLATE_REGISTRY[id]);
