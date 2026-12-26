/** How long each thing at the front may take. The tests shorten what they wait for. */
export const TIMES = {
  /** An answer that takes longer comes in an envelope: well inside the 125 seconds Cloudflare waits for one to begin. */
  patienceMs: 60_000,
  /** The Worker gives an envelope up after 45 seconds of silence (`src/lib/origin/forward.ts`). */
  heartbeatMs: 5_000,
  /** Nobody waits longer at the door: past it the calm page says more than a blank one, and Cloudflare ends a body
   * that nobody has read from for 30 seconds. */
  waitMs: 20_000,
  /** What still has its place after this gives it on: a slow database or reader holds it up, or it publishes. */
  keepMs: 15_000,
  /** A body comes whole within this: 8 MiB at 0.37 Mbit/s. A page whose connection is slower sends less of a file at
   * once (`source-upload.ts`). */
  bodyMs: 180_000,
  /** And it brings its least in each of these (`take-in.ts`). */
  paceMs: 15_000,
  /** What came whole waits this long for a place in the app. The last sounds of six hours of video wait for the first
   * ones, which take up to 110 seconds; the workflow's node that asks gives up after 300. */
  bodyWaitMs: 180_000,
} as const

export type Times = { readonly [Name in keyof typeof TIMES]: number }
