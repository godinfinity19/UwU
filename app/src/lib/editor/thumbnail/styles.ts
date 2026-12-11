/**
 * ── The looks a creative thumbnail is painted in (ADR-161) ─────────────────
 *
 * House styles, written by us as words and drawn from the thumbnails the owner designs by hand for his own channel:
 * the dramatic story picture and the elegant series picture (`docs/research/creative-thumbnails.md`). A person picks
 * one by its id, so nothing but these words of ours reaches a model: no customer's own pictures are handed to one
 * (ADR-138). A new look is a new entry here, never an `if` in a brief. Pure and client-safe.
 *
 * The palettes a look suits are the ones its idea may choose; the lettering is how our typesetter sets the words, which
 * no painter ever draws; the band is where those words go unless the idea moves them.
 */

/** The colour stories an idea may choose, each named in words the painter reads. */
export const PALETTES = {
  'purple-gold': 'deep purple and violet shadows with warm gold light and golden sparks',
  'red-gold': 'rich crimson and deep red with glowing gold accents',
  amber: 'warm amber and honey light against deep brown and teal shadows',
  'blue-gold': 'midnight blue and teal with burnished gold highlights',
  emerald: 'deep emerald and jade green with soft gold light',
  cream: 'soft cream, ivory and champagne with warm gold accents',
} as const;
export type Palette = keyof typeof PALETTES;

/** How our typesetter sets the words: gold with depth, a white brush hand, or a cream calligraphy. */
export type Lettering = 'gold' | 'brush' | 'cream';

/** Where the words go: across the upper quarter, or in the lower third above the platform's own buttons. */
export type WordsBand = 'top' | 'lower';

export type ThumbnailStyle = {
  /** what the painter is told about the look, after the faces and the idea */
  readonly look: string;
  readonly lettering: Lettering;
  readonly band: WordsBand;
  /** the palettes this look suits, the first its own */
  readonly palettes: readonly Palette[];
};

export const THUMBNAIL_STYLES = {
  /** a magical scene: glow, sparks and objects of wonder around the speaker */
  mystic: {
    look: 'A magical, luminous scene built around the speaker: objects of wonder that fit the idea, floating glowing particles and golden sparks, soft volumetric light rays, a crystal-clear glow on the subject, and a rich, saturated colour grade like a fantasy film poster.',
    lettering: 'gold',
    band: 'top',
    palettes: ['purple-gold', 'blue-gold', 'emerald', 'red-gold'],
  },
  /** a still from a film that tells the idea: props, a second figure as a silhouette, cinematic light */
  story: {
    look: 'A dramatic still from a film that tells the idea at a glance: real props, a second figure only as a dark silhouette in the background when the idea has one, warm practical lights in the scene, deep shadows, a little haze, and cinematic contrast like a movie poster.',
    lettering: 'brush',
    band: 'top',
    palettes: ['amber', 'red-gold', 'blue-gold'],
  },
  /** an elegant interior with one large object behind the speaker that stands for the theme */
  series: {
    look: 'An elegant, softly lit interior with one large sculpted object behind the speaker that stands for the theme, set off-centre, polished stone and gold details, gentle window light, shallow depth of field, and a refined, magazine-cover finish.',
    lettering: 'cream',
    band: 'lower',
    palettes: ['cream', 'amber', 'emerald'],
  },
} as const satisfies Readonly<Record<string, ThumbnailStyle>>;

export type ThumbnailStyleId = keyof typeof THUMBNAIL_STYLES;

/** Whether a value is a style's id: a page hands one in, so a name every object inherits is not one. */
export const isThumbnailStyle = (value: unknown): value is ThumbnailStyleId => typeof value === 'string' && Object.hasOwn(THUMBNAIL_STYLES, value);
