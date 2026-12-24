/**
 * ── The report's calendar: days and hours by the customer's own clock ───────
 *
 * A report is due when the clock on the customer's wall shows the hour they chose, and it covers the whole day before,
 * from one midnight to the next in their time zone. When the clocks change a day has 23 or 25 hours and an hour is
 * missing or comes twice; a time is then read as RFC 5545 §3.3.5 reads it: a missing one as much later as the clock went
 * forward, one that comes twice the first time. So every day has exactly one report, and every moment is in one day.
 *
 * Days are `YYYY-MM-DD`, hours `HH:MM`, moments epoch milliseconds. Pure: the zones are the runtime's own (`Intl`).
 */

const DAY_MS = 86_400_000;
const MIDNIGHT = '00:00';

export type Schedule = {
  readonly timeZone: string;
  /** the hour on the wall, `HH:MM` */
  readonly at: string;
};

/** A report's moment, and the day it covers. */
export type Due = { readonly day: string; readonly at: number };

/** Moments, the first in the day and the last out of it. */
export type Span = { readonly from: number; readonly until: number };

/** What a wall clock shows at a moment, given as the moment UTC would show the same. */
type WallClock = (at: number) => number;

function wallClockIn(timeZone: string): WallClock {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  });
  return (at) => {
    const shown = Object.fromEntries(format.formatToParts(at).map(({ type, value }) => [type, Number(value)]));
    return Date.UTC(shown.year ?? 0, (shown.month ?? 1) - 1, shown.day ?? 1, shown.hour ?? 0, shown.minute ?? 0, shown.second ?? 0);
  };
}

function dayAfter(day: string, days = 1): string {
  return new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * The moment the wall clock shows `time` on `day`. The offsets of a day before and a day after stand on either side of
 * any change near it: the earlier one is right unless the clock had already changed by then.
 */
function momentOf(day: string, time: string, wallClock: WallClock): number {
  const wall = Date.parse(`${day}T${time}:00Z`);
  const withOffsetOf = (near: number): number => wall - (wallClock(near) - near);
  const before = withOffsetOf(wall - DAY_MS);
  if (wallClock(before) === wall) return before;
  const after = withOffsetOf(wall + DAY_MS);
  return wallClock(after) === wall ? after : before;
}

/** The first report due after `after`. */
export function nextDue({ timeZone, at }: Schedule, after: number): Due {
  const wallClock = wallClockIn(timeZone);
  const today = new Date(wallClock(after)).toISOString().slice(0, 10);
  // from yesterday, whose report a missing hour may carry past midnight
  let on = dayAfter(today, -1);
  while (momentOf(on, at, wallClock) <= after) on = dayAfter(on);
  return { day: dayAfter(on, -1), at: momentOf(on, at, wallClock) };
}

/** The moments `day` covers in a time zone. */
export function spanOf(day: string, timeZone: string): Span {
  const wallClock = wallClockIn(timeZone);
  return { from: momentOf(day, MIDNIGHT, wallClock), until: momentOf(dayAfter(day), MIDNIGHT, wallClock) };
}
