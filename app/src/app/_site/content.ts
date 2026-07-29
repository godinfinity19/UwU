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

import type { IconName } from '@/components/ui/Icon';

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
    'ارفع الجلسة الطويلة مرة واحدة — والاستديو يقصّها مقاطع قصيرة، يكتب الكابشن بلهجتك، ويجدول النشر على الخمس منصات. انت بتوافق بس.',
  placeholder: 'الصق رابط فيديو يوتيوب طويل',
  cta: 'جرّبه',
  /* `✦` and not `·` — the same separator the reference uses, and the only
     decorative glyph on the page */
  micro: 'مفيش كارت مطلوب  ✦  ٣ فيديوهات في الشهر مجانًا للأبد',
  invalid: 'اكتب رابط كامل يبدأ بـ https://',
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
    quote: 'كنت بقعد ساعتين أقص وأكتب كابشن. بقت ربع ساعة مراجعة.',
    name: 'اسم العميل',
    role: 'ريفيو مؤقت',
  },
  {
    kind: 'tip',
    title: 'انشر في وقتك انت',
    body: 'أفضل وقت محسوب من تفاعلك، مش من قائمة عامة.',
    href: '#what',
    cta: 'إزاي بيتحسب',
  },
];

export const NAV_LINKS = [
  { href: '#how', label: 'إزاي بيشتغل' },
  { href: '#what', label: 'المميزات' },
  { href: '#price', label: 'الأسعار' },
  { href: '#faq', label: 'أسئلة' },
];

/** the KPI strip — same shape as the dashboard's, because it is the same component */
export const FACTS: { label: string; value: number; suffix?: string; note: string }[] = [
  { label: 'منصات من رفعة واحدة', value: 5, note: 'يوتيوب · تيك توك · إنستجرام · فيسبوك · سناب' },
  { label: 'متوسط طول المقطع', value: 90, suffix: 'ث', note: 'مقصوص على جملة كاملة مش على وقت ثابت' },
  { label: 'تبويبات بتفتحها بإيدك', value: 0, note: 'النشر والجدولة من نفس الشاشة' },
  { label: 'خطوات عليك انت', value: 1, note: 'المراجعة. الباقي بيمشي لوحده' },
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
  lede: 'ترفع الجلسة الطويلة مرة واحدة. الاستديو يقراها ويطلّع لكل منصة النسخة اللي بتشتغل عندها — المقاس، والطول، والكابشن، والهاشتاجات. نفس الفكرة، بخمس لهجات.',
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
  youtube: 'Shorts رأسي ٩:١٦. العنوان بيتكتب قصير عشان ميتقطّعش في التوصيات، والروابط بتروح للوصف.',
  facebook: 'Reels رأسي. أول سطر في الكابشن هو الخُطّاف — الباقي بيتلوى تحت «المزيد» فبيتكتب تاني.',
  instagram: 'Reels ٩:١٦ مع غلاف مقتطع من أحسن فريم، والهاشتاجات بتتوزّع على السياق مش بتترصّ في الآخر.',
  tiktok: '٩:١٦ بمساحة آمنة تحت لواجهة التطبيق. الكابشن والهاشتاجات في نفس الحقل، فالعدّ بيتحسب سوا.',
  snapchat: 'Spotlight رأسي، مفيش حروف على حرف الشاشة، والصوت بيبدأ من أول ثانية مش بعد مقدمة.',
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
  { name: 'n8n', state: 'live', lines: ['سيرفرك الخاص', 'بيئتك، مفاتيحك'] },
  { name: 'Make', state: 'soon', lines: ['سيرفرك الخاص', 'بيئتك، مفاتيحك'] },
  { name: 'Zapier', state: 'soon', lines: ['سيرفرك الخاص', 'بيئتك، مفاتيحك'] },
  { name: 'Albato', state: 'soon', lines: ['سيرفرك الخاص', 'بيئتك، مفاتيحك'] },
  { name: 'ActivePieces', state: 'soon', lines: ['سيرفرك الخاص', 'بيئتك، مفاتيحك'] },
];

export const ENV_SECTION = {
  eyebrow: 'البيئة',
  title: 'بيشتغل جوّه سيرفرك، مش جوّه سيرفرنا',
  lede: 'الأتمتة بتعيش في بيئتك انت. المفاتيح بتتخزّن مشفّرة عندك، والاستديو بيدق الجرس بس.',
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
/**
 * The landing page's numeral system, in **one** place — and its existence is a flag.
 *
 * `lib/format.ts` renders Latin digits, because `lib/i18n.ts` sets `NUMERALS = 'latn'`:
 * the whole dashboard shows `19`, not `١٩`, inside Arabic UI. That is a deliberate,
 * named decision with a single point of control and I am not touching it.
 *
 * This page's prose, though, is Arabic-Indic throughout — ٩:١٦, ٥ منصات, ٣ فيديوهات —
 * and none of it goes through a formatter, because it is all string literals. So the
 * landing page's numerals were never governed by the product's numeral system at all.
 * The first version of the pricing count-up used `group()` and became the one Latin
 * number on a page of Arabic-Indic ones, inside a card whose own feature list says ٣.
 *
 * So: everything the page *formats* comes through here, and it matches the prose. The
 * open question — whether the landing page should adopt the product's Latin numerals
 * for consistency with the app, or keep its own for the marketing voice — is now one
 * line plus a sweep of the literals in this file, rather than a hunt.
 */
export const siteNum = new Intl.NumberFormat('ar-EG', { numberingSystem: 'arab' });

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
    body: 'كل مقطع له بداية ونهاية طبيعية، ومعاه خريطة توريك جاي من فين في الفيديو الأصلي — عشان تشوف لو المودل بيحلب نفس الخمس دقايق ولا بيقرا الساعة كلها.',
    span: 7,
    ink: true,
    pattern: 'cut',
    demo: 'clip',
  },
  {
    icon: 'captions',
    eyebrow: 'الكابشن',
    title: 'كابشن تلقائي بلغة الفيديو',
    body: 'كابشن وهاشتاجات لكل منصة على حدة، مبنية على اللي اتقال في المقطع مش على قالب.',
    span: 5,
    demo: 'caption',
  },
  {
    icon: 'sparkles',
    eyebrow: 'المساعد',
    title: 'منظومة واحدة، مساعد واحد',
    body: 'الأدوات اللي بتقرا مفتوحة، واللي بتكتب بتعدّي على نفس الحارس اللي الأزرار بتعدّي عليه — عشان ميبقاش فيه مسار نشر تاني غير محسوب.',
    span: 7,
    pattern: 'grid',
    demo: 'gate',
  },
  {
    icon: 'team',
    eyebrow: 'الفريق',
    title: 'مهام الفريق',
    body: 'طابور مراجعة يعرف مين ماسك إيه.',
    span: 5,
    demo: 'feed',
  },
];

/** the three rows inside the team-tasks card, cycling one at a time */
export const TEAM_FEED: { name: string; status: string }[] = [
  { name: 'محمود', status: 'بيراجع' },
  { name: 'سارة', status: 'بتعدّل' },
  { name: 'كريم', status: 'بيخطّط' },
];

export const STEPS: { icon: IconName; n: string; title: string; body: string }[] = [
  {
    icon: 'upload',
    n: '٠١',
    title: 'ارفع',
    body: 'رابط أو ملف. الاستديو بيقراه، بيفرّغ الصوت، وبيدوّر على اللحظات اللي تستاهل تتقص.',
  },
  {
    icon: 'check-circle',
    n: '٠٢',
    title: 'راجع',
    body: 'كل مقطع بدرجة وكابشن مقترح، وبتشوف جزء الفيديو اللي جاي منه. توافق أو تعدّل أو ترفض.',
  },
  {
    icon: 'send',
    n: '٠٣',
    title: 'انشر',
    body: 'اللي وافقت عليه بيروح لكل منصة موصولة بمقاسها — دلوقتي، أو في أفضل وقت محسوب من بياناتك.',
  },
];

/** the closing panel — the wireframe's last section, verbatim */
export const CLOSING = {
  title: 'مش عارف تبدأ منين؟',
  lede: 'كلّمنا وهنمشي معاك على أول فيديو خطوة بخطوة — أو ابدأ بنفسك دلوقتي، الحساب مجاني.',
  primary: 'ابدأ بنفسك',
  secondary: 'تواصل معانا',
} as const;

export const TIERS: {
  name: string;
  /** the number, not a string: the same value feeds `CountUp` and the rendered
   *  price, so a tier cannot display one figure and count to another */
  amount: number;
  per: string;
  note: string;
  featured: boolean;
  cta: string;
  rows: string[];
}[] = [
  {
    name: 'البداية',
    amount: 0,
    per: 'مجانًا',
    note: 'للتجربة على فيديو أو اتنين في الشهر.',
    featured: false,
    cta: 'ابدأ مجانًا',
    rows: ['٣ فيديوهات في الشهر', 'منصّتين موصولين', 'قص وكابشن تلقائي', 'جدولة أساسية'],
  },
  {
    name: 'المنشئ',
    amount: 19,
    per: 'دولار / شهر',
    note: 'للي بينشر بانتظام على كل المنصات.',
    featured: true,
    cta: 'ابدأ ١٤ يوم تجربة',
    rows: [
      '٣٠ فيديو في الشهر',
      'الخمس منصات',
      'أفضل وقت نشر محسوب من بياناتك',
      'أهداف شهرية ومتابعة الوتيرة',
      'تحليلات لكل منصة',
    ],
  },
  {
    name: 'الفريق',
    amount: 49,
    per: 'دولار / شهر',
    note: 'لما يبقى فيه أكتر من واحد بيراجع وينشر.',
    featured: false,
    cta: 'كلّمنا',
    rows: ['فيديوهات بلا حد', 'أعضاء وأدوار وصلاحيات', 'طابور مراجعة وموافقات', 'سجل كامل لكل تشغيلة', 'دعم بأولوية'],
  },
];

export const FAQ: { q: string; a: string }[] = [
  {
    q: 'إزاي بيختار اللحظات اللي بيقصّها؟',
    a: 'بيفرّغ الصوت الأول، وبعدين بيدوّر على الأماكن اللي فيها جملة كاملة ليها بداية ونهاية — سؤال وجوابه، أو نقطة اتشرحت وخلصت. كل مقطع بيطلع بدرجة، وانت شايف جزء الفيديو الأصلي اللي جاي منه، فتحكم بنفسك مش تصدّق الدرجة وخلاص.',
  },
  {
    q: 'هل بينشر من غير ما أوافق؟',
    a: 'لأ. مفيش مقطع بيسيب المنصة قبل موافقتك، والجدولة نفسها بتحصل بعد الموافقة. النشر التلقائي الكامل إعداد بتفتحه بنفسك، وبيفضل مقفول افتراضيًا.',
  },
  {
    q: 'لو منصّة رفضت النشر بيحصل إيه؟',
    a: 'بيتوقف عندها هي بس والباقي بيكمّل. المنصة اللي وقفت بتظهر في «نظرة عامة» مكتوب عليها السبب — توكن انتهى، حساب مش موصول، بيانات ناقصة — ومعاها الزرار اللي يصلّحها. مفيش فشل صامت.',
  },
  {
    q: 'مين بيشوف الفيديوهات بتاعتي؟',
    a: 'إنت وأعضاء فريقك اللي انت مضيفهم. مفاتيح المنصات بتتخزّن مشفّرة ومبترجعش للمتصفح تاني بعد ما تتدخل — ولا حتى لك.',
  },
  {
    q: 'أقدر أستخدمه بالعربي؟',
    a: 'أيوه. الواجهة عربي وإنجليزي، والاتجاه بيتقلب مع اللغة. الكابشن والهاشتاجات بتتولّد بلغة الفيديو نفسه.',
  },
  {
    q: 'أقدر ألغي في أي وقت؟',
    a: 'أيوه، من الإعدادات وبضغطة واحدة، وبتكمّل لآخر الشهر المدفوع. مفيش مكالمة ومفيش نموذج تملاه.',
  },
];

export const FOOT_COLS: { title: string; links: { label: string; href: string }[] }[] = [
  {
    title: 'المنتج',
    links: [
      { label: 'إزاي بيشتغل', href: '#how' },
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
