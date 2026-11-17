import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { PLATFORM_IDS } from '@/lib/platforms/brand';

import anchors from './lts-art.json';

/** `app/public/`: the pictures the page fetches live under it. */
const PUBLIC = fileURLToPath(new URL('../../../../../public/', import.meta.url));

/** The served sizes, as `art.tsx` declares them. */
const SIZES = { hero: { width: 800, height: 600 }, stack: { width: 560, height: 560 } } as const;

describe('the Long to Shorts pictures and the plates the logos lie on', () => {
  it.each(PLATFORM_IDS)('has every picture the page asks for in %s', (id) => {
    for (const piece of ['hero', 'stack']) expect(existsSync(join(PUBLIC, 'brand/lts', `${piece}-${id}.webp`))).toBe(true);
  });

  it('has the long video the one-video band shows', () => {
    expect(existsSync(join(PUBLIC, 'brand/lts/screen-youtube.webp'))).toBe(true);
  });

  it('keeps each plate inside its picture, square on the page', () => {
    for (const piece of ['hero', 'stack'] as const) {
      const plate = anchors[piece];
      expect(plate.x).toBeGreaterThanOrEqual(0);
      expect(plate.y).toBeGreaterThanOrEqual(0);
      expect(plate.x + plate.w).toBeLessThanOrEqual(1);
      expect(plate.y + plate.h).toBeLessThanOrEqual(1);
      // the plate faces the camera, so it lands as a square: the logo laid on it is never stretched
      expect(plate.w * SIZES[piece].width).toBeCloseTo(plate.h * SIZES[piece].height, 0);
    }
  });
});
