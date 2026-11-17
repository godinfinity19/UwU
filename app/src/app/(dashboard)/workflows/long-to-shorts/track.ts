/**
 * ── The long video's timeline in its picture (`art.tsx` `ScreenSweep`) ──
 *
 * Blender measures the timeline's two ends and each cut's place along it (`render.py` `track_of`, written to
 * `lts-art.json`); the page draws a line there for its playhead. Pure, so its geometry is tested on its own.
 */

/** The timeline's two ends as fractions of the picture (top-left origin), and each cut's start and end along it. */
export type Track = {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly cuts: readonly (readonly number[])[];
};

/** Where a line starts (% of the picture), how long it runs (% of its width) and how it leans (degrees). */
export type TrackBox = { readonly left: number; readonly top: number; readonly width: number; readonly angle: number };

/**
 * The timeline as a box on a picture whose height is `ratio` times its width. A picture is drawn whole in its box
 * (`object-contain` on the render's own ratio), so the fractions Blender measured are fractions of the box; a
 * height fraction is turned into width units before the length and the lean are taken.
 */
export function trackBox(track: Track, ratio: number): TrackBox {
  const dx = track.x1 - track.x0;
  const dy = (track.y1 - track.y0) * ratio;
  return { left: track.x0 * 100, top: track.y0 * 100, width: Math.hypot(dx, dy) * 100, angle: (Math.atan2(dy, dx) * 180) / Math.PI };
}
