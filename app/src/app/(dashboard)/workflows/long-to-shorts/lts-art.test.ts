import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { PLATFORM_IDS } from '@/lib/platforms/brand';

import anchors from './lts-art.json';
import { trackBox } from './track';

/** `app/public/`: the pictures the page fetches live under it. */
const PUBLIC = fileURLToPath(new URL('../../../../../public/', import.meta.url));

/** The served sizes, as `art.tsx` declares them. */
const SIZES = { hero: { width: 800, height: 600 }, stack: { width: 560, height: 560 }, screen: { width: 640, height: 480 } } as const;

describe('the Long to Shorts pictures and the plates the logos lie on', () => {
  it.each(PLATFORM_IDS)('has every picture the page asks for in %s', (id) => {
    for (const piece of ['hero', 'stack', 'screen']) expect(existsSync(join(PUBLIC, 'brand/lts', `${piece}-${id}.webp`))).toBe(true);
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

  it('keeps the long video\'s timeline inside its picture, its three cuts in order along it', () => {
    const track = anchors.screen;
    for (const value of [track.x0, track.y0, track.x1, track.y1]) {
      expect(value).toBeGreaterThan(0);
      expect(value).toBeLessThan(1);
    }
    expect(track.x1).toBeGreaterThan(track.x0);
    expect(track.cuts).toHaveLength(3);
    let before = 0;
    for (const [start = -1, end = -1] of track.cuts) {
      expect(start).toBeGreaterThanOrEqual(before);
      expect(end).toBeGreaterThan(start);
      expect(end).toBeLessThanOrEqual(1);
      before = end;
    }
  });
});

describe('trackBox', () => {
  it('places a level line where it starts, as long as it runs', () => {
    expect(trackBox({ x0: 0.1, y0: 0.5, x1: 0.9, y1: 0.5, cuts: [] }, 0.75)).toEqual({ left: 10, top: 50, width: 80, angle: 0 });
  });

  it('reads a height fraction in width units before it measures a leaning line', () => {
    // 0.8 of a 3:4 picture's height is 0.6 of its width: the line runs 0.6 across and 0.6 down
    const box = trackBox({ x0: 0, y0: 0, x1: 0.6, y1: 0.8, cuts: [] }, 0.75);
    expect(box.width).toBeCloseTo(84.853, 3);
    expect(box.angle).toBeCloseTo(45, 6);
  });
});
