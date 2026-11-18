/**
 * ── The macOS genie, as geometry (the owner's order of 2026-11-17) ───────────
 *
 * A window closes into the button that opened it the way a Mac window goes into the Dock: the edge facing the
 * button is pulled first and pinches toward it, the sides bend into a funnel, and the far edge follows until the
 * whole window has gone into the button; opening plays the same path backwards. The window is drawn as horizontal
 * strips (`components/motion/genie.ts` clones it once per strip), and each strip is warped onto its own four-cornered
 * piece of the funnel by a projective matrix (`warpOf`): its content bends with the funnel, and two strips meet on
 * the same points, so the outline is one unbroken curve. Pure: no DOM, no clock.
 */

export type Rect = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
export type Point = { readonly x: number; readonly y: number };
/** A strip's piece of the funnel on the screen: top-left, top-right, bottom-right, bottom-left. */
export type Quad = readonly [Point, Point, Point, Point];
/** CSS `matrix3d`, its sixteen values in the order CSS reads them (column by column). */
export type Matrix3d = readonly number[];

/** A strip about this tall bends smoothly; more cost more clones for nothing an eye catches. */
const STRIP_PX = 60;
const MIN_STRIPS = 6;
const MAX_STRIPS = 14;
/** The leading edge has reached the button by this much of the way; the far edge starts after this much. */
const LEAD_ENDS = 0.72;
const TRAIL_STARTS = 0.22;
/** The funnel has fully formed by this much of the way. */
const FUNNEL_FORMED = 0.45;
/** From this much of the way, the whole window narrows into the button, its far edge too. */
const ALL_NARROW_FROM = 0.6;
/** How narrow the funnel gets at the button: two pixels each side of its middle. */
const NECK_HALF = 2;
/** A strip this flat has gone into the button: it is folded to a point, not divided by its height. */
const FLAT_PX = 0.01;
const POINT_SCALE = 1e-4;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
const lerp = (from: number, to: number, k: number): number => from + (to - from) * k;
const easeInQuad = (k: number): number => k * k;
const easeInOutSine = (k: number): number => -(Math.cos(Math.PI * k) - 1) / 2;
const smoothstep = (k: number): number => k * k * (3 - 2 * k);

/** How many strips a window of this height is cut into. */
export function stripCount(height: number): number {
  return Math.min(MAX_STRIPS, Math.max(MIN_STRIPS, Math.round(height / STRIP_PX)));
}

type Funnel = { readonly top: number; readonly bottom: number; readonly at: (y: number) => { readonly center: number; readonly half: number } };

/**
 * Whether the window's bottom edge leads into the button (the button is lower than the window's middle). Each strip is
 * then narrower at its bottom; otherwise at its top. Anything a strip draws past its band belongs on its wider side:
 * past its narrower side its sides soon meet, and a warp carries the points beyond them away to infinity.
 */
export function leadsDown(panel: Rect, target: Point): boolean {
  return target.y >= panel.y + panel.height / 2;
}

/** The window's outline at `t` of the way into the button: its top and bottom, and its middle and half-width at a height. */
function funnelAt(panel: Rect, target: Point, t: number): Funnel {
  const down = leadsDown(panel, target);
  const leadFrom = down ? panel.y + panel.height : panel.y;
  const trailFrom = down ? panel.y : panel.y + panel.height;
  const lead = lerp(leadFrom, target.y, easeInQuad(clamp01(t / LEAD_ENDS)));
  const trail = lerp(trailFrom, target.y, easeInQuad(clamp01((t - TRAIL_STARTS) / (1 - TRAIL_STARTS))));
  const formed = easeInOutSine(clamp01(t / FUNNEL_FORMED));
  const allNarrow = easeInQuad(clamp01((t - ALL_NARROW_FROM) / (1 - ALL_NARROW_FROM)));
  // the neck rides the leading edge, wherever the button is (below the window, above it, or beside it): a height
  // keeps the window's width in proportion to its distance from that edge, until the whole window narrows at the end
  const span = Math.max(1, Math.abs(trail - lead));
  const middle = panel.x + panel.width / 2;
  const at = (y: number) => {
    const neck = (1 - smoothstep(clamp01(Math.abs(y - lead) / span))) * formed;
    const pinch = Math.max(neck, allNarrow);
    return { center: lerp(middle, target.x, pinch), half: lerp(panel.width / 2, NECK_HALF, pinch) };
  };
  return { top: down ? trail : lead, bottom: down ? lead : trail, at };
}

/** Every strip's piece of the funnel at `t` of the way into the button (0 the window as it stands, 1 gone into it). */
export function genieQuads(panel: Rect, target: Point, strips: number, t: number): Quad[] {
  const funnel = funnelAt(panel, target, t);
  return Array.from({ length: strips }, (_, i) => {
    const y0 = lerp(funnel.top, funnel.bottom, i / strips);
    const y1 = lerp(funnel.top, funnel.bottom, (i + 1) / strips);
    const upper = funnel.at(y0);
    const lower = funnel.at(y1);
    return [
      { x: upper.center - upper.half, y: y0 },
      { x: upper.center + upper.half, y: y0 },
      { x: lower.center + lower.half, y: y1 },
      { x: lower.center - lower.half, y: y1 },
    ];
  });
}

/** Where a point of a strip, in the window's own pixels, lands under a warp (relative to the window's top-left). */
export function warpPoint(m: Matrix3d, point: Point): Point {
  const at = (i: number): number => m[i] ?? 0;
  const w = at(3) * point.x + at(7) * point.y + at(15);
  return { x: (at(0) * point.x + at(4) * point.y + at(12)) / w, y: (at(1) * point.x + at(5) * point.y + at(13)) / w };
}

/** A 2D projective map (x' = (Ax + By + C) / (Gx + Hy + I), the same for y) as CSS `matrix3d`. */
function asMatrix3d(a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number): Matrix3d {
  return [a, d, 0, g, b, e, 0, h, 0, 0, 1, 0, c, f, 0, i];
}

/**
 * The warp that lays a strip (the window's band from `top` to `bottom`, `width` wide, in its own pixels) onto its
 * piece of the funnel, relative to the window's top-left `origin`: the square-to-quad map of Heckbert's texture
 * mapping, after the band is scaled to the unit square. A strip with no height left is folded to a point.
 */
export function warpOf(width: number, top: number, bottom: number, quad: Quad, origin: Point): Matrix3d {
  const [p0, p1, p2, p3] = quad.map((corner) => ({ x: corner.x - origin.x, y: corner.y - origin.y })) as [Point, Point, Point, Point];
  const band = bottom - top;
  const flat = Math.max(p3.y - p0.y, p2.y - p1.y) < FLAT_PX;
  const sx = p0.x - p1.x + p2.x - p3.x;
  const sy = p0.y - p1.y + p2.y - p3.y;
  const dx1 = p1.x - p2.x;
  const dx2 = p3.x - p2.x;
  const dy1 = p1.y - p2.y;
  const dy2 = p3.y - p2.y;
  const det = dx1 * dy2 - dx2 * dy1;
  if (flat || band <= 0 || Math.abs(det) < 1e-9) {
    const centerX = (p0.x + p1.x + p2.x + p3.x) / 4;
    const centerY = (p0.y + p1.y + p2.y + p3.y) / 4;
    return asMatrix3d(POINT_SCALE, 0, centerX - (POINT_SCALE * width) / 2, 0, POINT_SCALE, centerY - (POINT_SCALE * (top + bottom)) / 2, 0, 0, 1);
  }
  const g = (sx * dy2 - dx2 * sy) / det;
  const h = (dx1 * sy - sx * dy1) / det;
  const a = p1.x - p0.x + g * p1.x;
  const b = p3.x - p0.x + h * p3.x;
  const d = p1.y - p0.y + g * p1.y;
  const e = p3.y - p0.y + h * p3.y;
  // the square's u runs across the band (x / width), its v down it ((y - top) / band)
  return asMatrix3d(a / width, b / band, p0.x - (b * top) / band, d / width, e / band, p0.y - (e * top) / band, g / width, h / band, 1 - (h * top) / band);
}

/** The most one frame may move the genie's clock: two frames of a 60 Hz screen. */
export const GENIE_MAX_STEP_MS = 34;
/**
 * The most the genie's clock may fall behind the clock on the wall: one stall of the screen, with room. A browser
 * just started stops for 367 to 383 ms three frames into its first opening, while its graphics process draws a
 * warped picture for the first time (measured 2026-11-18; a page loaded again in the same browser does not). Held
 * to less than that, the clock caught the stall up at once and the opening jumped over a third of itself.
 */
export const GENIE_MAX_LAG_MS = 420;

export type GenieClock = { readonly started: number; readonly last: number; readonly elapsed: number };

/**
 * The genie's own clock. A window's picture is painted for the first time on its first frames, and those come late:
 * read against the clock on the wall, the motion would open already part of the way through, which is what the eye
 * calls catching. So a frame that comes late moves the motion one step, never a jump: a stall is a pause, and the
 * whole motion is drawn after it. That alone would play the genie in slow motion wherever frames stay rare (a slow
 * device, a window behind another), so the motion is never allowed further behind the wall than one stall.
 */
export const genieClock = {
  start: (now: number): GenieClock => ({ started: now, last: now, elapsed: 0 }),
  tick: (clock: GenieClock, now: number): GenieClock => ({
    started: clock.started,
    last: now,
    elapsed: Math.max(clock.elapsed + Math.min(now - clock.last, GENIE_MAX_STEP_MS), now - clock.started - GENIE_MAX_LAG_MS),
  }),
};
