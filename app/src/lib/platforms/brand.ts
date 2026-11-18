/**
 * ── The platforms a workflow page shows, as their owners publish them ───────
 *
 * Each logo is the platform's own file, scaled down and nothing else (no crop, no recolour, no shadow on the
 * mark): YouTube's "Core YouTube icon" (its brand resources), Instagram's glyph and Facebook's logo (Meta's
 * Brand Resource Center), TikTok's icon (TikTok for Developers' logo pack), X's logo (its brand toolkit) and
 * Snapchat's Ghost (lifted, path for path, from the page of Snap's September 2025 brand guidelines that shows it,
 * both of Snap's download links being dead), all fetched 2026-11-16/17 at the owner's word.
 *
 * Every colour is measured, never typed from memory (ISSUES ME-56): YouTube's red from its icon and the pink its
 * own player's progress bar ends on (`linear-gradient(90deg, #FF0033 80%, #FF2791)`); Instagram's gradient along
 * its glyph's diagonal; Facebook's blue from its logo; TikTok's black, cyan and red from its icon; X's black from
 * its logo; Snap Yellow from its guidelines (p. 11). A tint is the official colour mixed with white, and says so.
 * `app/scripts/lts-art/render.py` lights the page's pictures with the same colours (`brand.test.ts` holds them
 * together). Client-safe: no zod, no server import.
 */

export const PLATFORM_IDS = ['youtube', 'instagram', 'facebook', 'tiktok', 'x', 'snapchat'] as const;
export type PlatformId = (typeof PLATFORM_IDS)[number];

/** Four colours from bottom-left to top-right, the way the brands' own gradients run (YouTube's at 45°). */
export type Grade = readonly [string, string, string, string];

export type PlatformBrand = {
  readonly id: PlatformId;
  /** the platform's own name, never translated */
  readonly name: string;
  /** the official logo, scaled to 256 pixels on its longer side, in `public/` */
  readonly logo: string;
  /** its pixel size, so the page reserves the space before the file arrives */
  readonly width: number;
  readonly height: number;
  /** the page's colour while this platform is shown */
  readonly grade: Grade;
  /** words and line icons in the platform's colour on the page's paper, 4.5:1 or more */
  readonly ink: string;
  /** a glyph drawn on the grade: white, or black where the platform pairs its colour with black */
  readonly on: '#FFFFFF' | '#000000';
  /** a dark platform's pictures are black devices */
  readonly tone: 'light' | 'dark';
  /** what its logo sits on in a tile: white, or the platform's own ground (Snap's Ghost on Snap Yellow) */
  readonly ground: string;
};

export const PLATFORMS: Readonly<Record<PlatformId, PlatformBrand>> = {
  youtube: {
    id: 'youtube', name: 'YouTube', logo: '/brand/platforms/youtube.png', width: 256, height: 219,
    grade: ['#FF0033', '#FF0033', '#FF0033', '#FF2791'], ink: '#E0022F', on: '#FFFFFF', tone: 'light', ground: '#FFFFFF',
  },
  instagram: {
    id: 'instagram', name: 'Instagram', logo: '/brand/platforms/instagram.png', width: 256, height: 256,
    grade: ['#F7CC45', '#ED6C43', '#EA3595', '#DC2FBC'], ink: '#C42BA8', on: '#FFFFFF', tone: 'light', ground: '#FFFFFF',
  },
  facebook: {
    // the second half is a tint of Facebook blue (25% white)
    id: 'facebook', name: 'Facebook', logo: '/brand/platforms/facebook.png', width: 256, height: 256,
    grade: ['#0866FF', '#0866FF', '#468CFF', '#468CFF'], ink: '#0866FF', on: '#FFFFFF', tone: 'light', ground: '#FFFFFF',
  },
  tiktok: {
    id: 'tiktok', name: 'TikTok', logo: '/brand/platforms/tiktok.png', width: 256, height: 256,
    grade: ['#25F4EE', '#000000', '#000000', '#FE2C55'], ink: '#000000', on: '#FFFFFF', tone: 'dark', ground: '#FFFFFF',
  },
  x: {
    // the grey is a tint of X's black (18% white)
    id: 'x', name: 'X', logo: '/brand/platforms/x.png', width: 250, height: 256,
    grade: ['#000000', '#2E2E2E', '#2E2E2E', '#000000'], ink: '#000000', on: '#FFFFFF', tone: 'dark', ground: '#FFFFFF',
  },
  snapchat: {
    // the second half is a tint of Snap Yellow (35% white); Snap sets black on its yellow, so the ink is black
    id: 'snapchat', name: 'Snapchat', logo: '/brand/platforms/snapchat.png', width: 256, height: 256,
    grade: ['#FFFC00', '#FFFC00', '#FFFD59', '#FFFD59'], ink: '#000000', on: '#000000', tone: 'light', ground: '#FFFC00',
  },
};

/** A platform's brand when its official file is in the project; null for one that has none yet (ISSUES `W-38`). */
export function brandOf(id: string): PlatformBrand | null {
  return (PLATFORM_IDS as readonly string[]).includes(id) ? PLATFORMS[id as PlatformId] : null;
}

/**
 * What a platform without its official file wears where it can be published to (ISSUES `W-38`): the product's own ink
 * on white from the token block (`globals.css`), its initial standing for the logo no one may redraw.
 */
export const UNBRANDED_STYLE: Readonly<Record<string, string>> = {
  '--platform-1': 'var(--ink-900)',
  '--platform-2': 'var(--ink-900)',
  '--platform-3': 'var(--ink-700)',
  '--platform-4': 'var(--ink-700)',
  '--platform-ink': 'var(--ink-900)',
  '--platform-on': '#FFFFFF',
  '--platform-ground': '#FFFFFF',
};

/** How long one platform stays before the next takes its place. */
export const PLATFORM_DWELL_MS = 4000;

/** The platform after `id` in the page's order, back to the first after the last. */
export function nextPlatform(id: PlatformId): PlatformId {
  const at = PLATFORM_IDS.indexOf(id);
  return PLATFORM_IDS[(at + 1) % PLATFORM_IDS.length] ?? PLATFORM_IDS[0];
}

/** The custom properties a page wears while `id` is shown (`globals.css`, PLATFORM THEME). */
export function platformStyle(id: PlatformId): Readonly<Record<string, string>> {
  const brand = PLATFORMS[id];
  return {
    '--platform-1': brand.grade[0],
    '--platform-2': brand.grade[1],
    '--platform-3': brand.grade[2],
    '--platform-4': brand.grade[3],
    '--platform-ink': brand.ink,
    '--platform-on': brand.on,
    '--platform-ground': brand.ground,
  };
}
