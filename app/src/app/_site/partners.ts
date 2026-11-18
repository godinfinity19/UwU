/**
 * ── The companies that support UwUMat9 through their startup programs (the owner's word of 2026-11-18, ADR-123) ──
 *
 * One list for the landing's partners block and the partners page, so the two can never name a partner, a program
 * or a link differently. It holds only the programs the owner confirmed he was accepted into, and says of each what
 * the company makes and where it truly stands with the product: one we build with, one that is planned, or a
 * program we hold that is not part of UwUMat9 yet. None is said to work inside the product: the privacy policy
 * names the processors of a customer's data, and a partner that becomes one is named there first (the test holds
 * it). Every partnership is non-exclusive.
 *
 * A logo is only the company's official file, put in `public/brand/partners/` at the owner's word, never drawn
 * from memory (ISSUES `W-38`); until it is there the partner's name is set in type. Client-safe.
 */

export type Words = { readonly en: string; readonly ar: string };

/** What a partner's work is about, as the page's filter groups them. */
export const PARTNER_CATEGORIES = ['voice', 'spatial', 'ai', 'data', 'support'] as const;
export type PartnerCategory = (typeof PARTNER_CATEGORIES)[number];

/**
 * Where a partner stands with UwUMat9 today. `inProduct` is kept for the day one runs inside the product for
 * customers: no partner holds it now, and one that does must be named in the privacy policy first.
 */
export type Standing = 'build' | 'planned' | 'program' | 'inProduct';

/** An official logo file, at its own drawn size. */
export type PartnerLogo = { readonly src: string; readonly width: number; readonly height: number };

export type Partner = {
  /** the partner's address on the partners page (`/partners#cartesia`) */
  readonly id: string;
  /** the name a reader knows it by */
  readonly name: string;
  /** the company behind it, where that is another name */
  readonly company: string | null;
  /** the program we hold, by its own name */
  readonly program: string;
  readonly category: PartnerCategory;
  readonly url: string;
  /** the partner's own domain: its link may go nowhere else */
  readonly domain: string;
  readonly standing: Standing;
  /** what the company makes, in a sentence */
  readonly makes: Words;
  /** where it stands with UwUMat9, in a sentence */
  readonly withUs: Words;
  readonly logo: PartnerLogo | null;
  /** one of the grants whose terms ask for attribution: shown first, on the landing too */
  readonly featured: boolean;
};

const NOT_YET: Words = {
  en: 'We hold its startup program. It is not part of UwUMat9 yet.',
  ar: 'نحن أعضاء في برنامجها للشركات الناشئة، ولم تدخل UwUMat9 بعد.',
};

export const PARTNERS: readonly Partner[] = [
  {
    id: 'cartesia',
    name: 'Cartesia',
    company: null,
    program: 'Cartesia Startups',
    category: 'voice',
    url: 'https://cartesia.ai',
    domain: 'cartesia.ai',
    standing: 'program',
    makes: {
      en: 'Real-time voice models. Sonic turns text into natural speech fast enough for a live conversation.',
      ar: 'نماذج صوت لحظية. يحوّل Sonic النص إلى كلام طبيعي بسرعة تكفي لمحادثة حيّة.',
    },
    withUs: NOT_YET,
    // cartesia.ai/brand, cartesia-logo-primary.svg
    logo: { src: '/brand/partners/cartesia.svg', width: 579, height: 83 },
    featured: true,
  },
  {
    id: 'rodin',
    name: 'Rodin',
    company: 'Deemos · Hyper3D',
    program: 'Deemos Creator Technology Partner',
    category: 'spatial',
    url: 'https://hyper3d.ai',
    domain: 'hyper3d.ai',
    standing: 'program',
    makes: {
      en: 'Rodin turns images and text into 3D models with clean geometry and PBR textures, ready for Blender and game engines.',
      ar: 'يحوّل Rodin الصور والنصوص إلى نماذج ثلاثية الأبعاد بهندسة نظيفة وخامات PBR، جاهزة للعمل في Blender ومحرّكات الألعاب.',
    },
    withUs: NOT_YET,
    logo: null,
    featured: true,
  },
  {
    id: 'elevenlabs',
    name: 'ElevenLabs',
    company: null,
    program: 'ElevenLabs Grants',
    category: 'voice',
    url: 'https://elevenlabs.io',
    domain: 'elevenlabs.io',
    standing: 'program',
    makes: {
      en: 'AI voice: lifelike speech, voice cloning and dubbing across dozens of languages.',
      ar: 'صوت بالذكاء الاصطناعي: كلام قريب من الحقيقي، واستنساخ أصوات، ودبلجة بعشرات اللغات.',
    },
    withUs: NOT_YET,
    // elevenlabs.io/brand, elevenlabs-logo-black.svg
    logo: { src: '/brand/partners/elevenlabs.svg', width: 694, height: 90 },
    featured: true,
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    company: null,
    program: 'Claude for Startups',
    category: 'ai',
    url: 'https://www.anthropic.com',
    domain: 'anthropic.com',
    standing: 'build',
    makes: {
      en: 'An AI safety and research company. Its Claude models reason, write and code.',
      ar: 'شركة أبحاث وأمان في الذكاء الاصطناعي، ونماذجها Claude تفكّر وتكتب وتبرمج.',
    },
    withUs: {
      en: 'We build UwUMat9 with Claude: its code, its reviews and its words in both languages.',
      ar: 'نبني UwUMat9 مستعينين بنماذج Claude: في الكود والمراجعات والكلام باللغتين.',
    },
    // anthropic.com, the wordmark its own header draws
    logo: { src: '/brand/partners/anthropic.svg', width: 570, height: 64 },
    featured: false,
  },
  {
    id: 'clickhouse',
    name: 'ClickHouse',
    company: null,
    program: 'ClickHouse for Startups',
    category: 'data',
    url: 'https://clickhouse.com',
    domain: 'clickhouse.com',
    standing: 'planned',
    makes: {
      en: 'A column-oriented database for real-time analytics over very large tables.',
      ar: 'قاعدة بيانات عمودية للتحليلات اللحظية على جداول ضخمة.',
    },
    withUs: {
      en: 'Planned as the store for run history once runs outgrow one database.',
      ar: 'مخطط لها أن تحفظ سجل التشغيلات حين يكبر عن قاعدة بيانات واحدة.',
    },
    // clickhouse.com, the wordmark its own header draws
    logo: { src: '/brand/partners/clickhouse.svg', width: 135, height: 40 },
    featured: false,
  },
  {
    id: 'confluent',
    name: 'Confluent',
    company: null,
    program: 'Confluent for Startups',
    category: 'data',
    url: 'https://www.confluent.io',
    domain: 'confluent.io',
    standing: 'program',
    makes: {
      en: 'A data streaming platform built on Apache Kafka, moving events between systems as they happen.',
      ar: 'منصة بثّ بيانات مبنية على Apache Kafka، تنقل الأحداث بين الأنظمة لحظة وقوعها.',
    },
    withUs: NOT_YET,
    // confluent.io, the wordmark its own header draws
    logo: { src: '/brand/partners/confluent.svg', width: 175, height: 36 },
    featured: false,
  },
  {
    id: 'intercom',
    name: 'Intercom',
    company: null,
    program: 'Intercom Early Stage',
    category: 'support',
    url: 'https://www.intercom.com',
    domain: 'intercom.com',
    standing: 'program',
    makes: {
      en: 'A customer service platform, with Fin, an AI agent that answers customers.',
      ar: 'منصة لخدمة العملاء، ومعها Fin، وكيل ذكاء اصطناعي يجيب العملاء.',
    },
    withUs: NOT_YET,
    // intercom.com, the wordmark its own header draws
    logo: { src: '/brand/partners/intercom.svg', width: 620, height: 102 },
    featured: false,
  },
  {
    id: 'meshy',
    name: 'Meshy',
    company: null,
    program: 'Meshy Enterprise API',
    category: 'spatial',
    url: 'https://www.meshy.ai',
    domain: 'meshy.ai',
    standing: 'program',
    makes: {
      en: 'Textured 3D models from text and images, for fast work on 3D assets.',
      ar: 'نماذج ثلاثية الأبعاد بخاماتها من النص والصور، لعمل سريع على الأصول ثلاثية الأبعاد.',
    },
    withUs: NOT_YET,
    logo: null,
    featured: false,
  },
];

/** The grants that ask for attribution, first on the partners page. */
export const FEATURED_PARTNERS: readonly Partner[] = PARTNERS.filter((partner) => partner.featured);

/**
 * The area every logo in the landing's band is drawn at (px²), not one height: a long wordmark and a compact one then
 * weigh the same to the eye, which is what makes a band of logos read as equal sizes (ADR-124).
 */
export const BAND_LOGO_AREA = 2600;

/** A logo's drawn size in the band, at the band's one area, from its own proportions. */
export function bandSize(logo: PartnerLogo): { width: number; height: number } {
  const ratio = logo.width / logo.height;
  const height = Math.sqrt(BAND_LOGO_AREA / ratio);
  return { width: Math.round(height * ratio), height: Math.round(height) };
}

/** The partners a filter shows, in the page order. */
export function partnersIn(category: PartnerCategory | 'all'): readonly Partner[] {
  return category === 'all' ? PARTNERS : PARTNERS.filter((partner) => partner.category === category);
}
