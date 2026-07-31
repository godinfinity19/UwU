/**
 * Every string on the public site, in one file.
 *
 * `app/_site/` is a private folder — the leading underscore keeps Next.js from
 * routing it — so the marketing surface lives beside the product without adding
 * a URL segment. The page itself is `app/page.tsx`, i.e. the root domain.
 *
 * Deliberately absent: customer counts, testimonials, company logos. There are
 * none yet, and inventing them would put fabricated social proof on a page real
 * people are meant to trust. Everything numeric below is a *product fact* — true
 * because of how the product is built.
 */

import { PLANS, PLAN_ORDER, monthlyReelAllowance } from '@/lib/plans/catalog';
import type { IconName } from '@/components/ui/Icon';

/**
 * The landing page's numeral system, in **one** place — and its existence is a flag.
 *
 * `lib/format.ts` renders Latin digits, because `lib/i18n.ts` sets `NUMERALS = 'latn'`:
 * the whole dashboard shows `19`, not `١٩`, inside Arabic UI. That is a deliberate,
 * named decision with a single point of control and I am not touching it.
 *
 * This page's prose, though, is Arabic-Indic throughout — ٩:١٦, ٥ منصات — and none of
 * it goes through a formatter, because it is all string literals. So the landing
 * page's numerals were never governed by the product's numeral system at all. The
 * first version of the pricing count-up used `group()` and became the one Latin
 * number on a page of Arabic-Indic ones.
 *
 * So: everything the page *formats* comes through here, and it matches the prose. The
 * open question — whether the landing page should adopt the product's Latin numerals
 * for consistency with the app, or keep its own for the marketing voice — is now one
 * line plus a sweep of the literals in this file, rather than a hunt.
 *
 * It is declared HERE, above every export that reads it, because `HERO` and `TIERS`
 * format numbers at module-evaluation time — a `const` used before its declaration
 * is a temporal-dead-zone throw, not a hoisted `undefined`.
 */
export const siteNum = new Intl.NumberFormat('ar-EG', { numberingSystem: 'arab' });

/** the five platforms, in the product's fixed categorical order */
export const PLATFORMS: { label: string; series: 1 | 2 | 3 | 4 | 5 }[] = [
  { label: 'يوتيوب', series: 1 },
  { label: 'تيك توك', series: 2 },
  { label: 'إنستجرام', series: 3 },
  { label: 'فيسبوك', series: 4 },
  { label: 'سناب شات', series: 5 },
];

/**
 * The five platforms as *brand marks* — the hero's floating tiles, the row under
 * the frame, and the colour the mechanics card cycles through.
 *
 * Kept apart from `SERIES_*` on purpose. `series` is the product's categorical
 * palette: five hues chosen to be told apart in a chart, validated against each
 * other, and deliberately **not** the platforms' own colours. These are the
 * platforms' own colours, and they belong to the marketing surface only — a chart
 * that used them would be unreadable and would break the rule that a filter
 * changing the series count must not repaint the survivors.
 *
 * `deep` is the second gradient stop, which is what gives a flat tile a light
 * source. `ink` marks the one brand whose colour needs a dark glyph on it —
 * Snapchat's yellow, where white would vanish.
 */
export type PlatformMark = {
  key: 'youtube' | 'facebook' | 'instagram' | 'tiktok' | 'snapchat';
  label: string;
  color: string;
  deep: string;
  ink?: boolean;
};

export const PLATFORM_MARKS: PlatformMark[] = [
  { key: 'facebook', label: 'فيسبوك', color: '#3B86FF', deep: '#0A3F99' },
  { key: 'youtube', label: 'يوتيوب', color: '#FF3B30', deep: '#8E0F0B' },
  { key: 'instagram', label: 'إنستجرام', color: '#E1467F', deep: '#5B2AB8' },
  { key: 'tiktok', label: 'تيك توك', color: '#F5305F', deep: '#141418' },
  { key: 'snapchat', label: 'سناب شات', color: '#FFE73A', deep: '#C9A400', ink: true },
];

/**
 * The hero's words.
 *
 * `title` + one entry from `HEADLINE_ROTATE` is the headline, and it is deliberately
 * one line: the rotating half changes width six times a cycle, and a headline that
 * wraps differently for two of its six states is a headline that moves the whole
 * page every four seconds.
 *
 * `description` is the sentence the headline cannot carry. «فيديو واحد، يوتيوب» says
 * what the product touches, not what it *does* — so the paragraph names the four
 * jobs in the order they happen (قص · كابشن · جدولة · نشر) and ends on the one thing
 * the reader is responsible for. It replaced a two-element `lede` array that nothing
 * rendered any more.
 *
 * The field asks for the thing the product actually eats — a long YouTube link. Not
 * an email: an email field promises a signup and tells the visitor nothing about what
 * the thing does, while a link field *is* the product's front door.
 */
export const HERO = {
  /** the fixed half of the headline; the rotating half is `HEADLINE_ROTATE` */
  title: 'فيديو واحد،',
  description:
    'ارفع الجلسة الطويلة مرة واحدة — يقصّها الاستوديو مقاطع قصيرة، ويكتب الوصف بلغة الفيديو نفسه، ويجدول النشر على المنصات الخمس. دورك هو الموافقة فحسب.',
  placeholder: 'الصق رابط فيديو يوتيوب طويل',
  cta: 'جرّبه',
  /* `✦` and not `·` — the same separator the reference uses, and the only
     decorative glyph on the page.
     The figure is read from the catalogue, never typed: a landing page whose
     free tier says one thing while `assertMonthlyQuota` admits another is a
     promise the server refuses at the till. */
  micro: `دون بطاقة ائتمان  ✦  ${siteNum.format(PLANS.free.monthlySourceVideos)} فيديو مصدر شهريًا مجانًا`,
  invalid: 'اكتب رابطًا كاملًا يبدأ بـ https://',
} as const;

/**
 * The headline's rotating half.
 *
 * The first entry is the original headline's own second half, in ink — so the
 * sentence a visitor reads first is still «فيديو واحد، كل المنصات», exactly as it
 * was, and the platforms are what it *becomes*. Rotating straight into a platform
 * name would have meant the page never once states its own promise in full.
 *
 * Two of the five platforms cannot be *written* in their colour and that is why
 * the entry is a union rather than a hex string. Snapchat's #FFFC00 is **1.07:1**
 * on paper — literally invisible — and TikTok's cyan is 1.5:1. So each brand gets
 * the form in which it is both itself and legible:
 *
 *   `color`    the hue works as ink. Every one below was computed against
 *              `paper`: YouTube 4.37:1 · Meta 4.61:1 · TikTok 4.08:1. The floor
 *              for text this size is 3:1, so all three clear it with room.
 *   `chip`     the identity is ink-on-colour. Snapchat's own logo is a black
 *              ghost on yellow, so the chip is not a workaround — it is the
 *              brand. 16.3:1.
 *   `gradient` Instagram's colour *is* a gradient. The pale-yellow stop from the
 *              official ramp is dropped: at 2.4:1 the first third of the word
 *              would have been a smear. What is left runs 4.3:1 → 5.2:1.
 */
export type Rotator =
  | { label: string; color: string }
  | { label: string; gradient: string }
  | { label: string; chip: { bg: string; fg: string } };

export const HEADLINE_ROTATE: Rotator[] = [
  { label: 'كل المنصات', color: '#18171A' },
  { label: 'يوتيوب', color: '#E62117' },
  { label: 'فيسبوك', color: '#0866FF' },
  { label: 'إنستجرام', gradient: 'linear-gradient(78deg,#DD2A7B 0%,#8134AF 52%,#515BD4 100%)' },
  { label: 'سناب شات', chip: { bg: '#FFFC00', fg: '#18171A' } },
  { label: 'تيك توك', color: '#EE1D52' },
];

/**
 * The glass slider under the capsule.
 *
 * ⚠️ **`kind: 'review'` is a placeholder and must not be published as-is.** There
 * is no customer and therefore no quote; the words below are mine, not anybody's.
 * Replace the quote, the name and the role with a real one — or delete the slide —
 * before this page is public. A fabricated testimonial is the single most
 * expensive thing that can sit on a landing page, because it is the one claim a
 * visitor cannot check and will not forgive.
 *
 * ⚠️ **The two `image` slides are placeholders too.** `public/site/slide-*.jpg` are
 * generated plates, not photographs — there are no photographs in this repo. Drop
 * real images at those exact two paths and nothing else changes: the card renders
 * them `fill` + `object-cover`, so any aspect ratio crops correctly.
 */
export type Slide =
  | { kind: 'image'; src: string; title: string }
  | { kind: 'review'; stars: number; quote: string; name: string; role: string }
  | { kind: 'tip'; title: string; body: string; href: string; cta: string };

/* Order is the sketch's, read right to left: the two narrow image cards first,
   then the two wide text cards. */
export const SLIDES: Slide[] = [
  {
    kind: 'image',
    src: '/site/slide-1.jpg',
    title: 'رابط واحد',
  },
  {
    kind: 'image',
    src: '/site/slide-2.jpg',
    title: 'فريق واحد',
  },
  {
    kind: 'review',
    stars: 5,
    quote: 'كنت أقضي ساعتين في القص وكتابة الأوصاف. صارت ربع ساعة مراجعة.',
    name: 'اسم العميل',
    role: 'مراجعة مؤقتة',
  },
  {
    kind: 'tip',
    title: 'انشر في وقتك أنت',
    body: 'أفضل وقت يُحسب من تفاعلك، لا من قائمة عامة.',
    href: '#what',
    cta: 'كيف يُحسب',
  },
];

export const NAV_LINKS = [
  { href: '#how', label: 'كيف يعمل' },
  { href: '#what', label: 'المميزات' },
  { href: '#price', label: 'الأسعار' },
  { href: '#faq', label: 'أسئلة' },
];

/** the KPI strip — same shape as the dashboard's, because it is the same component */
export const FACTS: { label: string; value: number; suffix?: string; note: string }[] = [
  { label: 'منصات من رفعة واحدة', value: 5, note: 'يوتيوب · تيك توك · إنستجرام · فيسبوك · سناب' },
  { label: 'متوسط طول المقطع', value: 90, suffix: 'ث', note: 'يُقَصّ عند جملة كاملة لا عند زمن ثابت' },
  { label: 'تبويبات تفتحها بنفسك', value: 0, note: 'النشر والجدولة من الشاشة نفسها' },
  { label: 'خطوات تقع عليك', value: 1, note: 'المراجعة. وما عداها يمضي وحده' },
];

/**
 * The mechanics section: five floating sources roped to one provider.
 *
 * The card **is** whichever platform is current — it takes that brand's hue grading
 * into black, wears its mark, and states what that platform actually gets. Every
 * 4.5 seconds it becomes the next one. That is the section's whole argument made
 * visually instead of in a sentence: the same card, five outputs.
 *
 * The order below is the cycle's order and it is the drawing's — YouTube first,
 * Snapchat last. It is deliberately *not* `PLATFORM_MARKS`' order, which is the hero
 * ring's clockwise arrangement and has no reason to match a narrative.
 */
/**
 * The head is written to be *read*, which means the title carries the claim on its own
 * and the lede is allowed to be a sentence rather than a feature list.
 *
 * "كل منصة تتكلّم لغتها" is the honest version of what the product does, and it is a
 * sharper promise than "five copies": the point is not that you get five files, it is
 * that the five are *different on purpose* — a Shorts title and a TikTok caption are
 * not the same object. The lede spends its first clause on the cost (one upload) and
 * its last on the shape of the result, and closes on the title's own metaphor so the
 * two are one thought instead of two.
 *
 * `title` is revealed a word at a time, so word count is a design constraint: six
 * words is one legible assembly at a 42ms step. Anything past ten reads as a machine
 * typing.
 */
export const MECHANICS = {
  eyebrow: 'المحرّك',
  title: 'مصدر واحد، وكل منصة تتكلّم لغتها.',
  lede: 'ترفع الجلسة الطويلة مرة واحدة. يقرؤها الاستوديو ويُخرج لكل منصة النسخة التي تصلح لها — المقاس، والطول، والوصف، والوسوم. الفكرة نفسها، بخمس لهجات.',
  cardKicker: 'المصدر الواحد',
  cardTitle: 'مصدر واحد',
  cardFoot: 'فيديو واحد داخل · خمس نسخ خارجة',
} as const;

/**
 * What each platform actually gets — the copy that swaps with the card.
 *
 * ⚠️ **These are the format *targets*, not a verified description of the studio's
 * output.** Each line states a real constraint of the platform it names — vertical
 * framing, where the caption's hook has to sit, whether hashtags live in the caption
 * or beside it — which is what a clipping tool has to respect to be useful at all.
 * But whether the pipeline honours each one today is a question for the studio's own
 * rules, not for this file. Check these against what it emits before publishing; a
 * landing page describing behaviour the product does not have is the same defect as
 * an invented testimonial, only harder to spot.
 *
 * Keyed by `PlatformMark['key']` so a platform cannot be added to the ring without
 * the compiler asking what it gets.
 */
export const SOURCE_COPY: Record<PlatformMark['key'], string> = {
  youtube: 'Shorts رأسي ٩:١٦. يُكتب العنوان قصيرًا كي لا يُقتطع في التوصيات، وتُحال الروابط إلى الوصف.',
  facebook: 'Reels رأسي. السطر الأول من الوصف هو الخُطّاف — وما بعده ينطوي تحت «المزيد»، فيُعاد كتابته.',
  instagram: 'Reels ٩:١٦ بغلاف مقتطع من أفضل لقطة، وتُوزَّع الوسوم على السياق بدل رصّها في النهاية.',
  tiktok: '٩:١٦ بمساحة آمنة أسفل الشاشة لواجهة التطبيق. الوصف والوسوم في الحقل نفسه، فيُحسب طولهما معًا.',
  snapchat: 'Spotlight رأسي، بلا حروف على حافة الشاشة، ويبدأ الصوت من الثانية الأولى لا بعد مقدمة.',
};

/**
 * The environment section — where the automation actually runs.
 *
 * ⚠️ **Only n8n is wired.** The capability registry says so and this page must not
 * say otherwise, so the other four carry `state: 'soon'` and render as a stated
 * intention rather than a green tick. A landing page claiming five integrations
 * that do not exist is the same defect as a settings page writing a value nobody
 * reads — it is just more expensive, because the reader is deciding whether to
 * trust the product at all.
 *
 * If any of the four becomes real, flip its `state` here and nothing else.
 */
/* Order is the layout: the section alternates them between its two columns, so
   index 0/2/4 land in the start column and 1/3 in the end one. There is no
   per-entry offset field — the cascade comes from the end column being pushed down
   half a card, and a `drop` value here that nothing read was this file documenting
   a geometry the page did not have. */
export const ENVIRONMENTS: {
  name: string;
  state: 'live' | 'soon';
  lines: [string, string];
}[] = [
  { name: 'n8n', state: 'live', lines: ['خادمك الخاص', 'بيئتك، ومفاتيحك'] },
  { name: 'Make', state: 'soon', lines: ['خادمك الخاص', 'بيئتك، ومفاتيحك'] },
  { name: 'Zapier', state: 'soon', lines: ['خادمك الخاص', 'بيئتك، ومفاتيحك'] },
  { name: 'Albato', state: 'soon', lines: ['خادمك الخاص', 'بيئتك، ومفاتيحك'] },
  { name: 'ActivePieces', state: 'soon', lines: ['خادمك الخاص', 'بيئتك، ومفاتيحك'] },
];

export const ENV_SECTION = {
  eyebrow: 'البيئة',
  title: 'يعمل داخل خادمك، لا داخل خادمنا',
  lede: 'الأتمتة تعيش في بيئتك أنت. المفاتيح تُخزَّن مشفَّرة لديك، والاستوديو يقرع الجرس لا أكثر.',
} as const;

/**
 * Four features on a 2×2 bento.
 *
 * `pattern` is the watermark behind the card — `cut` for the clip card, `grid` for
 * the ecosystem one. `feed` marks the one card whose body is a live list instead
 * of a paragraph.
 */
/**
 * Four features on a 2×2 bento, in the sketch's own order and widths.
 *
 * The sketch's two rows are **not** an even split: the start-side card is ~54% and
 * the end-side one ~46% — 7 and 5 of a 12-column grid. And the ink card is the
 * start-side one in row 1, which is where the drawing put the black panel.
 *
 * `span` is the column count. `pattern` is the watermark behind the card. `feed`
 * marks the one card whose body is a live list instead of a paragraph.
 */
export const FEATURES: {
  icon: IconName;
  eyebrow: string;
  title: string;
  body: string;
  span: 5 | 7;
  ink?: boolean;
  pattern?: 'cut' | 'grid';
  /**
   * Which running demonstration sits beside the copy. The mapping from this key to a
   * component lives in the DEMOS table in Features.tsx, so adding a feature cannot
   * silently get a card with an empty slot — the union has to be extended first.
   */
  demo?: 'clip' | 'caption' | 'gate' | 'feed';
}[] = [
  {
    icon: 'scissors',
    eyebrow: 'القص',
    title: 'قص ريلز على جملة كاملة',
    body: 'لكل مقطع بداية ونهاية طبيعيتان، ومعه خريطة تدلّك على موضعه من الفيديو الأصلي — لترى بنفسك أيستنزف النموذج الدقائق الخمس ذاتها أم يقرأ الساعة كاملة.',
    span: 7,
    ink: true,
    pattern: 'cut',
    demo: 'clip',
  },
  {
    icon: 'captions',
    eyebrow: 'الكابشن',
    title: 'وصف تلقائي بلغة الفيديو',
    body: 'وصف ووسوم لكل منصة على حدة، مبنيّة على ما قيل في المقطع لا على قالب جاهز.',
    span: 5,
    demo: 'caption',
  },
  {
    icon: 'sparkles',
    eyebrow: 'المساعد',
    title: 'منظومة واحدة، مساعد واحد',
    body: 'أدوات القراءة مفتوحة، وأدوات الكتابة تمرّ على الحارس نفسه الذي تمرّ عليه الأزرار — كي لا يوجد مسار نشر ثانٍ غير محسوب.',
    span: 7,
    pattern: 'grid',
    demo: 'gate',
  },
  {
    icon: 'team',
    eyebrow: 'الفريق',
    title: 'مهام الفريق',
    body: 'طابور مراجعة يعرف مَن يتولّى ماذا.',
    span: 5,
    demo: 'feed',
  },
];

/** the three rows inside the team-tasks card, cycling one at a time */
export const TEAM_FEED: { name: string; status: string }[] = [
  { name: 'محمود', status: 'يراجع' },
  { name: 'سارة', status: 'تُعدّل' },
  { name: 'كريم', status: 'يخطّط' },
];

export const STEPS: { icon: IconName; n: string; title: string; body: string }[] = [
  {
    icon: 'upload',
    n: '٠١',
    title: 'ارفع',
    body: 'رابط أو ملف. يقرؤه الاستوديو، ويفرّغ الصوت، ويبحث عن اللحظات الجديرة بالقص.',
  },
  {
    icon: 'check-circle',
    n: '٠٢',
    title: 'راجع',
    body: 'لكل مقطع درجة ووصف مقترح، وترى الجزء الذي جاء منه من الفيديو. توافق أو تُعدّل أو ترفض.',
  },
  {
    icon: 'send',
    n: '٠٣',
    title: 'انشر',
    body: 'ما وافقت عليه يذهب إلى كل منصة متصلة بمقاسها — الآن، أو في أفضل وقت يُحسب من بياناتك.',
  },
];

/** the closing panel — the wireframe's last section, verbatim */
export const CLOSING = {
  title: 'لا تعرف من أين تبدأ؟',
  lede: 'تواصل معنا لنسير معك في أول فيديو خطوة بخطوة — أو ابدأ بنفسك الآن، فالحساب مجاني.',
  primary: 'ابدأ بنفسك',
  secondary: 'تواصل معنا',
} as const;

/**
 * The pricing cards — **derived from `lib/plans/catalog.ts`, never retyped.**
 *
 * This block used to be three hand-written literals, and every one of them
 * disagreed with the product: it advertised ٣ videos a month on the free tier
 * where `assertMonthlyQuota` admits **one**, ٣٠ on the paid tier where the
 * catalogue says twelve, and «فيديوهات بلا حد» for a plan capped at forty. A
 * landing page that promises an allowance the server refuses at the first upload
 * is not a marketing exaggeration; it is a page that sells a product we then
 * decline to deliver.
 *
 * `amount` is `0` on every card **on purpose.** There is no payment integration
 * anywhere in this repository — no checkout, no provider, no webhook — so a
 * figure here would be an invented commercial fact, and `per` carries the
 * catalogue's own `priceNoteAr` instead. The moment a provider exists, the price
 * belongs in `catalog.ts` beside the allowance it buys, and this file keeps
 * reading it from there.
 *
 * `href` is what makes the card a real control rather than a decorative button:
 * the free tier goes to signup, and the paid tiers go to the contact route,
 * because being contacted IS how a paid plan is bought today.
 */
export const TIERS: {
  name: string;
  /** the number, not a string: the same value feeds `CountUp` and the rendered
   *  price, so a tier cannot display one figure and count to another */
  amount: number;
  per: string;
  note: string;
  featured: boolean;
  cta: string;
  href: string;
  rows: string[];
}[] = PLAN_ORDER.map((id) => {
  const plan = PLANS[id];
  const free = id === 'free';
  return {
    name: plan.nameAr,
    amount: 0,
    per: plan.priceNoteAr,
    note: plan.taglineAr,
    // The middle card is the recommended one, as in every pricing table.
    featured: id === 'creator',
    cta: free ? 'ابدأ مجانًا' : 'تواصل معنا',
    href: free ? '/signup' : '#contact',
    rows: [
      `${siteNum.format(plan.monthlySourceVideos)} فيديو مصدر شهريًا`,
      `حتى ${siteNum.format(monthlyReelAllowance(plan))} مقطعًا قصيرًا في الشهر`,
      `${siteNum.format(plan.seats)} من المقاعد`,
      'المنصات الخمس، وجدولة، وتحليلات',
      ...(id === 'free' ? [] : ['دعم ذو أولوية']),
      ...(id === 'business' ? ['جلسة تهيئة مباشرة عند التركيب'] : []),
    ],
  };
});

export const FAQ: { q: string; a: string }[] = [
  {
    q: 'كيف يختار اللحظات التي يقصّها؟',
    a: 'يفرّغ الصوت أولًا، ثم يبحث عن المواضع التي تحوي جملة كاملة لها بداية ونهاية — سؤال وجوابه، أو فكرة شُرحت وانتهت. يخرج كل مقطع بدرجة، وترى الجزء الذي جاء منه من الفيديو الأصلي، فتحكم بنفسك بدل أن تصدّق الدرجة وحدها.',
  },
  {
    q: 'هل ينشر دون موافقتي؟',
    a: 'لا. لا يغادر أي مقطع إلى منصة قبل موافقتك، والجدولة نفسها تقع بعد الموافقة. والنشر التلقائي الكامل إعدادٌ تفتحه بنفسك، ويبقى مغلقًا افتراضيًا.',
  },
  {
    q: 'ماذا يحدث إن رفضت منصة النشر؟',
    a: 'يتوقف عندها وحدها ويمضي الباقي. وتظهر المنصة المتوقّفة في «نظرة عامة» مكتوبًا عليها السبب — رمز وصول منتهٍ، أو حساب غير متصل، أو بيانات ناقصة — ومعها الزر الذي يصلحها. لا فشل صامت.',
  },
  {
    q: 'من يرى مقاطعي؟',
    a: 'أنت وأعضاء فريقك الذين أضفتهم. وتُخزَّن مفاتيح المنصات مشفَّرة ولا تعود إلى المتصفح بعد إدخالها — ولا حتى إليك.',
  },
  {
    q: 'هل أستطيع استخدامه بالعربية؟',
    a: 'نعم. الواجهة عربية وإنجليزية، ويتبدّل الاتجاه مع اللغة. ويُولَّد الوصف والوسوم بلغة الفيديو نفسه.',
  },
  {
    /* The honest answer, not the reassuring one. There is no billing provider in
       this codebase, so there is no subscription to cancel from settings and no
       "paid month" to run out — saying otherwise would promise a control that
       does not exist on any screen. */
    q: 'كيف يتم الاشتراك والإلغاء؟',
    a: 'الباقة المجانية تبدأ بالتسجيل فورًا ودون بطاقة. أمّا الباقتان المدفوعتان فتُفعَّلان بالتواصل معنا اليوم — لم تُدمَج بوابة دفع بعد، ولذلك لا يوجد خصم تلقائي ولا اشتراك يتجدّد من تلقاء نفسه، ويكفي أن تخبرنا للتوقّف.',
  },
];

export const FOOT_COLS: { title: string; links: { label: string; href: string }[] }[] = [
  {
    title: 'المنتج',
    links: [
      { label: 'كيف يعمل', href: '#how' },
      { label: 'المميزات', href: '#what' },
      { label: 'الأسعار', href: '#price' },
      { label: 'أسئلة', href: '#faq' },
    ],
  },
  {
    title: 'الحساب',
    links: [
      { label: 'تسجيل الدخول', href: '/login' },
      { label: 'حساب جديد', href: '/signup' },
      { label: 'نسيت كلمة السر', href: '/forgot' },
    ],
  },
  {
    title: 'الاستديو',
    links: [
      { label: 'نظرة عامة', href: '/overview' },
      { label: 'الدليل', href: '/help' },
    ],
  },
];
