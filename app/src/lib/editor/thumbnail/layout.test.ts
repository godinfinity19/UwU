import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { layoutWords, THUMBNAIL_BANDS, THUMBNAIL_LEADING, THUMBNAIL_SIDE, THUMBNAIL_SIZE } from './layout';

/**
 * Where a thumbnail's words are set, and how large (ADR-161): the typesetter's arithmetic, apart from any font. The
 * stand-in measure gives every letter half its size in width, at the 100-pixel size the measure is taken at.
 */

const PICTURE = { width: 1080, height: 1920 };
const halfEm = (text: string): number => text.length * 50;
/** The middle square Instagram's grid crops a 9:16 cover to, in rows of a 1920-row picture (`ig-user/media`, read 2026-12-15). */
const FEED_SQUARE = { top: 420, bottom: 1500 };
/** The media service's typesetter (`addons/media/uwu_media/clips/thumb.py`), read as written. */
const SERVICE = readFileSync(fileURLToPath(new URL('../../../../../addons/media/uwu_media/clips/thumb.py', import.meta.url)), 'utf8');

describe('laying out a thumbnail\'s words', () => {
  it('sets short words on one line, as large as the width and the ceiling allow, centred', () => {
    const layout = layoutWords('هياخد خطوة؟', 'top', PICTURE, halfEm);
    expect(layout).not.toBeNull();
    expect(layout?.lines).toEqual(['هياخد خطوة؟']);
    expect(layout?.x).toBe(540);
    // 11 letters at half an em fill 950 pixels at 172; the ceiling, 8.5% of the height, is 163
    expect(layout?.size).toBe(163);
  });

  it('breaks words into two balanced lines when that sets them larger than one line can', () => {
    const layout = layoutWords('ما القادم لك في العمل', 'top', PICTURE, halfEm);
    expect(layout?.lines).toEqual(['ما القادم', 'لك في العمل']);
    expect(layout?.size).toBe(163);
  });

  it('keeps words set high or low inside the middle square a feed crops to, clear of the top and bottom fifths (BUG-55)', () => {
    for (const band of ['top', 'lower'] as const) {
      for (const words of ['أفعاله ومشاعر', 'ما القادم لك في العمل']) {
        const layout = layoutWords(words, band, PICTURE, halfEm);
        if (!layout) throw new Error('expected a layout');
        const half = (layout.size * THUMBNAIL_LEADING) / 2;
        const top = layout.centres[0]! - half;
        const bottom = layout.centres.at(-1)! + half;
        expect(top).toBeGreaterThanOrEqual(FEED_SQUARE.top);
        expect(bottom).toBeLessThanOrEqual(FEED_SQUARE.bottom);
        expect(top).toBeGreaterThanOrEqual(PICTURE.height / 5);
        expect(bottom).toBeLessThanOrEqual(PICTURE.height * (4 / 5));
      }
    }
    const two = layoutWords('ما القادم لك في العمل', 'lower', PICTURE, halfEm);
    expect(two!.centres[1]! - two!.centres[0]!).toBeGreaterThan(two!.size);
  });

  it('sets the words at the same parts of the picture as the media service that draws them (ADR-167)', () => {
    expect(SERVICE).toContain(`BAND_TOP, BAND_LOWER = ${THUMBNAIL_BANDS.top}, ${THUMBNAIL_BANDS.lower}`);
    expect(SERVICE).toContain(`SIZE_CEILING, SIZE_FLOOR = ${THUMBNAIL_SIZE.ceiling}, ${THUMBNAIL_SIZE.floor}`);
    expect(SERVICE).toContain(`SIDE = ${THUMBNAIL_SIDE}`);
    expect(SERVICE).toContain(`LEADING = ${THUMBNAIL_LEADING}`);
  });

  it('refuses words that would be set too small to read on a phone\'s grid, rather than shrinking them', () => {
    expect(layoutWords('كلمة_طويلة_جدا_بلا_مسافات_ولا_تنكسر_أبدا_على_سطرين', 'top', PICTURE, halfEm)).toBeNull();
    expect(layoutWords('   ', 'top', PICTURE, halfEm)).toBeNull();
  });
});
