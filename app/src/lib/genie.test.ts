import { describe, expect, it } from 'vitest';

import { GENIE_MAX_LAG_MS, GENIE_MAX_STEP_MS, genieClock, genieQuads, leadsDown, stripCount, warpOf, warpPoint, type Point, type Quad, type Rect } from './genie';

/**
 * The macOS genie's geometry (the owner's order of 2026-11-17): a window drawn as horizontal strips, each warped onto
 * a four-cornered piece of a funnel that runs from the window into the button that opened it. Each promise is one the
 * eye checks: the window stands still at the start and is gone into the button at the end, its outline never breaks
 * between two strips, the edge facing the button leaves first and narrows first, no strip turns inside out wherever
 * the button is, and every strip's warp lands its four corners exactly on its piece of the funnel.
 */

const PANEL: Rect = { x: 100, y: 80, width: 720, height: 800 };
const BELOW: Point = { x: 300, y: 940 };
const ABOVE: Point = { x: 700, y: 20 };
const INSIDE_TOP: Point = { x: 460, y: 200 };

const near = (actual: number, expected: number, within = 0.01): void => {
  expect(Math.abs(actual - expected), `${actual} ≉ ${expected}`).toBeLessThanOrEqual(within);
};
const nearPoint = (actual: Point, expected: Point, within = 0.01): void => {
  near(actual.x, expected.x, within);
  near(actual.y, expected.y, within);
};

describe('stripCount', () => {
  it('cuts a window into strips about sixty pixels tall, six to fourteen of them', () => {
    expect(stripCount(800)).toBe(13);
    expect(stripCount(120)).toBe(6);
    expect(stripCount(2000)).toBe(14);
  });
});

describe('genieQuads', () => {
  it('leaves the window as it stands at the start', () => {
    const band = PANEL.height / 8;
    genieQuads(PANEL, BELOW, 8, 0).forEach(([topLeft, , bottomRight], i) => {
      nearPoint(topLeft, { x: PANEL.x, y: PANEL.y + i * band });
      nearPoint(bottomRight, { x: PANEL.x + PANEL.width, y: PANEL.y + (i + 1) * band });
    });
  });

  it('has drawn the whole window into the button at the end', () => {
    for (const quad of genieQuads(PANEL, BELOW, 8, 1)) for (const corner of quad) nearPoint(corner, BELOW, 2.5);
  });

  it('keeps one unbroken outline: each strip’s lower corners are the next strip’s upper corners', () => {
    for (const target of [BELOW, ABOVE, INSIDE_TOP]) {
      for (const t of [0.15, 0.4, 0.65, 0.9]) {
        const quads = genieQuads(PANEL, target, 10, t);
        for (let i = 0; i + 1 < quads.length; i++) {
          const [, , upperRight, upperLeft] = quads[i] as Quad;
          const [lowerLeft, lowerRight] = quads[i + 1] as Quad;
          nearPoint(upperLeft, lowerLeft);
          nearPoint(upperRight, lowerRight);
        }
      }
    }
  });

  it('pulls the edge facing the button first, and narrows it first', () => {
    const quads = genieQuads(PANEL, BELOW, 10, 0.3);
    const [topLeft, topRight] = quads[0] as Quad;
    const [, , bottomRight, bottomLeft] = quads.at(-1) as Quad;
    expect(bottomLeft.y - (PANEL.y + PANEL.height)).toBeGreaterThan(topLeft.y - PANEL.y);
    expect(bottomRight.x - bottomLeft.x).toBeLessThan(topRight.x - topLeft.x);
  });

  it('never turns a strip inside out, wherever the button is', () => {
    for (const target of [BELOW, ABOVE, INSIDE_TOP, { x: -50, y: 2000 }]) {
      for (let k = 0; k <= 20; k++) {
        for (const [topLeft, topRight, bottomRight, bottomLeft] of genieQuads(PANEL, target, 9, k / 20)) {
          expect(topRight.x).toBeGreaterThanOrEqual(topLeft.x);
          expect(bottomRight.x).toBeGreaterThanOrEqual(bottomLeft.x);
          expect(bottomLeft.y).toBeGreaterThanOrEqual(topLeft.y);
        }
      }
    }
  });
});

describe('warpOf', () => {
  it('lands a strip’s four corners exactly on its piece of the funnel, and its middle inside it', () => {
    const origin = { x: PANEL.x, y: PANEL.y };
    for (const target of [BELOW, ABOVE]) {
      for (const t of [0.2, 0.55, 0.85]) {
        const quads = genieQuads(PANEL, target, 6, t);
        const band = PANEL.height / quads.length;
        quads.forEach((quad, i) => {
          const top = i * band;
          const bottom = top + band;
          const warp = warpOf(PANEL.width, top, bottom, quad, origin);
          const corners: Point[] = [
            { x: 0, y: top },
            { x: PANEL.width, y: top },
            { x: PANEL.width, y: bottom },
            { x: 0, y: bottom },
          ];
          corners.forEach((corner, k) => {
            const placed = warpPoint(warp, corner);
            const expected = quad[k] as Point;
            nearPoint({ x: placed.x + origin.x, y: placed.y + origin.y }, expected, 0.05);
          });
          const middle = warpPoint(warp, { x: PANEL.width / 2, y: (top + bottom) / 2 });
          expect(middle.y + origin.y).toBeGreaterThanOrEqual(quad[0].y - 0.05);
          expect(middle.y + origin.y).toBeLessThanOrEqual(quad[3].y + 0.05);
        });
      }
    }
  });

  it('keeps what a strip draws past its band on its wider side short of where its sides meet', () => {
    // CSS `matrix3d` lists its sixteen values column by column: a point's depth is m[3]·x + m[7]·y + m[15]
    const depth = (m: readonly number[], x: number, y: number): number => (m[3] ?? 0) * x + (m[7] ?? 0) * y + (m[15] ?? 0);
    const seam = 0.75;
    for (const target of [BELOW, ABOVE, INSIDE_TOP]) {
      const down = leadsDown(PANEL, target);
      for (let k = 0; k <= 20; k++) {
        const quads = genieQuads(PANEL, target, 13, k / 20);
        const band = PANEL.height / quads.length;
        quads.forEach((quad, i) => {
          const top = i * band;
          const bottom = top + band;
          const warp = warpOf(PANEL.width, top, bottom, quad, { x: PANEL.x, y: PANEL.y });
          const past = down ? top - seam : bottom + seam;
          for (const y of [top, bottom, past]) {
            for (const x of [0, PANEL.width]) expect(depth(warp, x, y), `strip ${i} at t=${k / 20}`).toBeGreaterThan(0);
          }
        });
      }
    }
  });

  it('folds a strip that has no height left to a point, instead of dividing by nothing', () => {
    const [quad] = genieQuads(PANEL, BELOW, 6, 1);
    const warp = warpOf(PANEL.width, 0, PANEL.height / 6, quad as Quad, { x: PANEL.x, y: PANEL.y });
    expect(warp.every(Number.isFinite)).toBe(true);
    const placed = warpPoint(warp, { x: PANEL.width, y: PANEL.height / 6 });
    nearPoint({ x: placed.x + PANEL.x, y: placed.y + PANEL.y }, BELOW, 2.5);
  });
});

describe('genieClock', () => {
  it('moves with the clock on the wall while frames come on time', () => {
    let clock = genieClock.start(1_000);
    for (const now of [1_016, 1_033, 1_050]) clock = genieClock.tick(clock, now);
    near(clock.elapsed, 50);
  });

  it('moves one step for a frame that comes late, never a jump', () => {
    // the first frames of a window's picture are the slow ones: each strip is painted for the first time
    const clock = genieClock.tick(genieClock.start(1_000), 1_120);
    expect(clock.elapsed).toBe(GENIE_MAX_STEP_MS);
  });

  it('never falls further behind the clock on the wall than it is allowed to', () => {
    // a screen that draws a few frames a second (a slow device, a window behind another): the motion still ends on
    // time, give or take the allowance, instead of playing in slow motion over a hidden window
    let clock = genieClock.start(0);
    for (const now of [400, 800, 1_200]) clock = genieClock.tick(clock, now);
    expect(clock.elapsed).toBe(1_200 - GENIE_MAX_LAG_MS);
  });

  it('takes one stall of the screen as a pause, and skips nothing of the motion', () => {
    // measured on a browser just started (2026-11-18): three frames into its first opening the screen stops for 367
    // to 383 ms, while the graphics process draws a warped picture for the first time. Caught up at once, the
    // opening jumped over a third of itself; the eye forgives a pause near the button, not that
    let clock = genieClock.start(0);
    for (const now of [17, 33, 50]) clock = genieClock.tick(clock, now);
    const before = clock.elapsed;
    clock = genieClock.tick(clock, 50 + 383);
    expect(clock.elapsed - before).toBe(GENIE_MAX_STEP_MS);
  });
});
