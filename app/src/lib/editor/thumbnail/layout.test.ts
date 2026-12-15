import { describe, expect, it } from 'vitest';

import { layoutWords, THUMBNAIL_SAFE } from './layout';

/**
 * Where a thumbnail's words are set, and how large (ADR-161): the typesetter's arithmetic, apart from any font. The
 * stand-in measure gives every letter half its size in width, at the 100-pixel size the measure is taken at.
 */

const PICTURE = { width: 1080, height: 1920 };
const halfEm = (text: string): number => text.length * 50;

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

  it('keeps words set high below the top eighth, which a 3:4 grid crops and a platform covers', () => {
    const layout = layoutWords('أفعاله ومشاعر', 'top', PICTURE, halfEm);
    if (!layout) throw new Error('expected a layout');
    const top = layout.centres[0]! - layout.size / 2;
    expect(top).toBeGreaterThanOrEqual(PICTURE.height * THUMBNAIL_SAFE.top);
  });

  it('keeps words set low above the bottom fifth, where a platform lays its buttons and caption', () => {
    const layout = layoutWords('ما القادم لك في العمل', 'lower', PICTURE, halfEm);
    if (!layout) throw new Error('expected a layout');
    const bottom = layout.centres.at(-1)! + layout.size / 2;
    expect(bottom).toBeLessThanOrEqual(PICTURE.height * (1 - THUMBNAIL_SAFE.bottom));
    expect(layout.centres[1]! - layout.centres[0]!).toBeGreaterThan(layout.size);
  });

  it('refuses words that would be set too small to read on a phone\'s grid, rather than shrinking them', () => {
    expect(layoutWords('كلمة_طويلة_جدا_بلا_مسافات_ولا_تنكسر_أبدا_على_سطرين', 'top', PICTURE, halfEm)).toBeNull();
    expect(layoutWords('   ', 'top', PICTURE, halfEm)).toBeNull();
  });
});
