/**
 * ── The companies that support UwUMat9 through their startup programs (the owner's word of 2026-11-18, ADR-123) ──
 *
 * One list for the landing's partners band and the partners page, so the two can never name a partner, a program or
 * a link differently. It holds only the programs the owner confirmed he was accepted into, and where each truly stands
 * with the product: one we build with, one that is planned, or a program we hold that is not part of UwUMat9 yet. None
 * is said to work inside the product: the privacy policy names the processors of a customer's data, and a partner that
 * becomes one is named there first (the test holds it). Every partnership is non-exclusive.
 *
 * Every partner wears its official logo, from a file the project holds (the owner's word of 2026-11-19, ADR-125): never
 * drawn from memory (ISSUES `W-38`) and never its name set in type in its place. A file's empty margin is cut away (an
 * SVG's viewBox to the box its shapes cover), so one area reads as one size. Client-safe.
 */

/**
 * Where a partner stands with UwUMat9 today. `inProduct` is kept for the day one runs inside the product for
 * customers: no partner holds it now, and one that does must be named in the privacy policy first.
 */
export type Standing = 'build' | 'planned' | 'program' | 'inProduct';

/** An official logo file, at its own proportions. */
export type PartnerLogo = {
  readonly src: string;
  readonly width: number;
  readonly height: number;
  /** the company publishes it only in white, for a dark ground: the light page draws it in ink */
  readonly white?: true;
};

export type Partner = {
  /** the partner's address on the partners page (`/partners#cartesia`) */
  readonly id: string;
  /** the name a reader knows it by, and what its logo says to a screen reader */
  readonly name: string;
  /** the program we hold, by its own name */
  readonly program: string;
  readonly url: string;
  /** the partner's own domain: its link may go nowhere else */
  readonly domain: string;
  readonly standing: Standing;
  readonly logo: PartnerLogo;
  /** one of the grants whose terms ask for attribution: shown first */
  readonly featured: boolean;
};

export const PARTNERS: readonly Partner[] = [
  {
    id: 'cartesia',
    name: 'Cartesia',
    program: 'Cartesia Startups',
    url: 'https://cartesia.ai',
    domain: 'cartesia.ai',
    standing: 'program',
    // cartesia.ai/brand, cartesia-logo-primary.svg
    logo: { src: '/brand/partners/cartesia.svg', width: 579, height: 83 },
    featured: true,
  },
  {
    id: 'rodin',
    name: 'Hyper3D Rodin',
    program: 'Deemos Creator Technology Partner',
    url: 'https://hyper3d.ai',
    domain: 'hyper3d.ai',
    standing: 'program',
    // hyper3d.ai, the wordmark its own header draws, the only one Hyper3D publishes: white, 208 by 34 (ISSUES W-116)
    logo: { src: '/brand/partners/hyper3d.png', width: 208, height: 34, white: true },
    featured: true,
  },
  {
    id: 'elevenlabs',
    name: 'ElevenLabs',
    program: 'ElevenLabs Grants',
    url: 'https://elevenlabs.io',
    domain: 'elevenlabs.io',
    standing: 'program',
    // elevenlabs.io/brand, elevenlabs-logo-black.svg
    logo: { src: '/brand/partners/elevenlabs.svg', width: 694, height: 90 },
    featured: true,
  },
  {
    id: 'anthropic',
    name: 'Anthropic',
    program: 'Claude for Startups',
    url: 'https://www.anthropic.com',
    domain: 'anthropic.com',
    standing: 'build',
    // anthropic.com, the wordmark its own header draws
    logo: { src: '/brand/partners/anthropic.svg', width: 570, height: 64 },
    featured: false,
  },
  {
    id: 'clickhouse',
    name: 'ClickHouse',
    program: 'ClickHouse for Startups',
    url: 'https://clickhouse.com',
    domain: 'clickhouse.com',
    standing: 'planned',
    // clickhouse.com, the wordmark its own header draws, its viewBox cut to the bars and the word
    logo: { src: '/brand/partners/clickhouse.svg', width: 124.1, height: 20.25 },
    featured: false,
  },
  {
    id: 'confluent',
    name: 'Confluent',
    program: 'Confluent for Startups',
    url: 'https://www.confluent.io',
    domain: 'confluent.io',
    standing: 'program',
    // confluent.io, the wordmark its own header draws
    logo: { src: '/brand/partners/confluent.svg', width: 175, height: 36 },
    featured: false,
  },
  {
    id: 'intercom',
    name: 'Intercom',
    program: 'Intercom Early Stage',
    url: 'https://www.intercom.com',
    domain: 'intercom.com',
    standing: 'program',
    // intercom.com, the wordmark its own header draws
    logo: { src: '/brand/partners/intercom.svg', width: 620, height: 102 },
    featured: false,
  },
  {
    id: 'meshy',
    name: 'Meshy',
    program: 'Meshy Enterprise API',
    url: 'https://www.meshy.ai',
    domain: 'meshy.ai',
    standing: 'program',
    // meshy.ai/media-kit, meshy-logo-128px-accent-on-white.svg (the full-colour wordmark for a white ground), its
    // viewBox cut to the mark and the word
    logo: { src: '/brand/partners/meshy.svg', width: 395, height: 116 },
    featured: false,
  },
];

/** The grants that ask for attribution, first wherever the partners are listed. */
export const FEATURED_PARTNERS: readonly Partner[] = PARTNERS.filter((partner) => partner.featured);

/**
 * The area every logo is drawn at (px²), not one height: a long wordmark and a compact one then weigh the same to the
 * eye, which is what makes a row of logos read as equal sizes (ADR-124). The landing's band is the smaller; the wall on
 * the partners page draws them larger from `lg`, and narrower screens draw every logo at one smaller scale, so the
 * weights stay equal there too (ADR-125).
 */
export const BAND_LOGO_AREA = 2600;
export const WALL_LOGO_AREA = 3600;

/** A logo's drawn size at an area, from its own proportions. */
export function sizeAtArea(logo: PartnerLogo, area: number): { width: number; height: number } {
  const ratio = logo.width / logo.height;
  const height = Math.sqrt(area / ratio);
  return { width: Math.round(height * ratio), height: Math.round(height) };
}

/** A logo's drawn size in the landing's band. */
export function bandSize(logo: PartnerLogo): { width: number; height: number } {
  return sizeAtArea(logo, BAND_LOGO_AREA);
}

/** A logo's drawn size in the partners page's wall, from `lg`. */
export function wallSize(logo: PartnerLogo): { width: number; height: number } {
  return sizeAtArea(logo, WALL_LOGO_AREA);
}
