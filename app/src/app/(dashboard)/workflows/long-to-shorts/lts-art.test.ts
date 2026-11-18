import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import sharp from 'sharp';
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

/** A served picture's mean luminance (WCAG's, 0 to 1) in a small square around a point given in fractions of it. */
async function luminanceAt(file: string, [x = 0, y = 0]: readonly number[]): Promise<number> {
  const SQUARE = 9;
  const picture = sharp(file);
  const { width = 0, height = 0 } = await picture.metadata();
  const edge = (at: number, size: number): number => Math.max(0, Math.min(size - SQUARE, Math.round(at * size) - Math.floor(SQUARE / 2)));
  const { data } = await picture
    .extract({ left: edge(x, width), top: edge(y, height), width: SQUARE, height: SQUARE })
    .flatten({ background: '#ffffff' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const linear = (byte: number): number => {
    const c = byte / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  let sum = 0;
  for (let i = 0; i < data.length; i += 3) sum += 0.2126 * linear(data[i] ?? 0) + 0.7152 * linear(data[i + 1] ?? 0) + 0.0722 * linear(data[i + 2] ?? 0);
  return sum / (data.length / 3);
}

/**
 * How far a speaker must stand from the picture beside them, in the pixels the page serves, at the two points
 * `render.py` found for each (`speaker_probes`: the head's middle, and the screen close beside it). On 2026-11-18
 * the owner found the speakers of X's and TikTok's pictures drawn and impossible to see: X measured 1.00, 1.01 and
 * 1.18 here, TikTok's long videos 1.12 and 1.32 (ISSUES `ME-142`). The four platforms he could read measured 1.43
 * to 2.64, and after the fix X measures 2.07 to 2.30 and TikTok 1.58 to 1.87.
 */
const SPEAKER_MIN = 1.4;

describe('the speaker inside a picture', () => {
  const probes = Object.entries(anchors.speakers).flatMap(([piece, speakers]) => speakers.map((speaker, i) => ({ piece, i, ...speaker })));

  it('is measured where the picture shows one', () => {
    // the hero's phone and its long video, and the one-video screen
    expect(probes.map(({ piece }) => piece).sort()).toEqual(['hero', 'hero', 'screen']);
  });

  it.each(PLATFORM_IDS)('can be seen against the picture behind them on %s', async (id) => {
    for (const { piece, i, on, beside } of probes) {
      const file = join(PUBLIC, 'brand/lts', `${piece}-${id}.webp`);
      const [figure, ground] = await Promise.all([luminanceAt(file, on), luminanceAt(file, beside)]);
      const ratio = (Math.max(figure, ground) + 0.05) / (Math.min(figure, ground) + 0.05);
      expect(ratio, `${piece}-${id}, speaker ${i + 1}`).toBeGreaterThanOrEqual(SPEAKER_MIN);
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
