/**
 * One instant per request, for the whole product.
 *
 * ## Why this is not `Date.now()` at every call site
 *
 * Nothing may call `Date.now()` during render. Every "منذ ساعتين", every
 * countdown, every "this week" bucket derives from ONE instant — which is what
 * keeps the server and client markup byte-identical: no hydration warning, and no
 * label that silently changes between paint and rehydrate.
 *
 * ## Why this file changed
 *
 * The design system this came from shipped it as a hard-coded literal
 * (`new Date('2026-07-27T09:40:00.000Z')`) with a comment saying "in a live build
 * this is the request timestamp". That comment was the entire specification, and
 * it had not been done — so against real rows every relative label was days out,
 * `publishedToday()` counted the wrong calendar day (which is exactly what a daily
 * publish limit is measured against), goal pace and `daysLeft` were wrong, the
 * 14-day trend window was anchored to a fixed point in the past, and a token that
 * expired after the frozen date still read as valid. None of it was visible while
 * the data was seeded, because the seed was generated around the same constant.
 *
 * ## How it works now
 *
 * `loadStudioData` stamps the request on the server, and `StudioProvider` calls
 * `setNow()` synchronously before the render that derives from it — so both sides
 * of the hydration boundary read the same value.
 *
 * The module-level holder is deliberate. The alternative — threading an instant
 * through all 1,100 lines of rules — would add a `now` parameter to every pure
 * function for no gain, because a React render pass is synchronous and cannot
 * interleave between `setNow()` and the `useMemo` that consumes it. Concurrent
 * server requests can overwrite each other's stamp, and that is acceptable by
 * construction: the values differ by milliseconds and every consumer is a relative
 * label or a day bucket.
 *
 * ⚠️ Never read this in a Server Action to make a decision — an action runs
 * outside the render that set the stamp. Call `Date.now()` there.
 */

/** Process start, so a caller running before any `setNow()` is still roughly right. */
let current = new Date();

/**
 * Pin the instant for this render. Called by `StudioProvider` with the timestamp
 * the server stamped on the data being rendered.
 */
export function setNow(iso: string | Date): void {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  // the provider pins on every render: the same instant again must not wind the running clock back
  if (Number.isNaN(d.getTime()) || d.getTime() === current.getTime()) return;
  current = d;
  pinnedAt = performance.now();
}

/** `performance.now()` when `current` last changed: what lets the pinned instant keep running. */
let pinnedAt = performance.now();

/**
 * The control plane's clock as this page last heard it, still running: the
 * pinned instant plus the time that has passed here since it was pinned. For
 * what moves between two reads of the server (a run's progress, ADR-098).
 *
 * It never reads the visitor's own clock, which may be minutes off, and every
 * read of the server pins it again, so it cannot drift. Labels and day buckets
 * keep `nowInstant()`: they must not change between the server's markup and
 * the browser's.
 */
export function runningNow(): number {
  return current.getTime() + (performance.now() - pinnedAt);
}

/** The one instant every relative label and every bucket derives from. */
export function nowInstant(): Date {
  return current;
}

/** the owner's working timezone — every wall-clock label is rendered in it */
export const TZ = 'Africa/Cairo';
