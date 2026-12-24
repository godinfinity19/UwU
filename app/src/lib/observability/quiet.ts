/**
 * One kind of trouble told to the error tracker once in `TROUBLE_QUIET_MS`, by a page and by a Worker's isolate alike
 * (ADR-169, W-247). The SDK's own dedupe compares an event with the one before it only, so an outage of something we
 * depend on, which is one cause, was told once for every failure it caused and could spend the tracker's quota in
 * minutes. A window lives in one page or one isolate, as the rest of their memory does: it bounds what one of them
 * sends and counts nothing across them.
 */

/** How long one kind of trouble is told once. */
export const TROUBLE_QUIET_MS = 10 * 60_000

/** How many kinds a window holds before it forgets them all, so new kinds never grow it without end. */
export const KINDS_HELD = 200

/** Whether to tell the tracker now, and when it is, how many of its kind were kept quiet since it was last told. */
export type Telling = { readonly tell: false } | { readonly tell: true; readonly quieted: number }

type Told = { at: number; quieted: number }

/** A kind told this long ago is kept quiet; once a clock went back, it is told again rather than wait for the clock. */
const isQuiet = (since: number): boolean => since >= 0 && since < TROUBLE_QUIET_MS

/** A window of its own, answering for one kind at a moment whether it is told. */
export function quietWindow(): (kind: string, now: number) => Telling {
  const told = new Map<string, Told>()
  return (kind, now) => {
    const last = told.get(kind)
    if (last && isQuiet(now - last.at)) {
      last.quieted += 1
      return { tell: false }
    }
    if (!last && told.size >= KINDS_HELD) told.clear()
    told.set(kind, { at: now, quieted: 0 })
    return { tell: true, quieted: last?.quieted ?? 0 }
  }
}
