'use client';

import { inOwnClock, inOwnDayTime } from '@/lib/format';
import type { Locale } from '@/lib/i18n';
import { useTakenOver } from '@/lib/steady-id';

/** What the reader's own clock says of an instant. */
export type OwnClock = {
  /** The day, the time and the clock's name: "Fri 20 Nov, 18:30 GMT+2". */
  readonly full: (iso: string) => string;
  /** The day and the time, for a list beside a time that names the clock: "Fri 18:30". */
  readonly dayTime: (iso: string) => string;
};

/**
 * The reader's own clock, which only their browser has: `null` while the server draws the page and while React takes
 * that page over, the clock from then on. A part drawn only in the browser, as a window opened by a press is, has it
 * at once.
 *
 * It is the one way to draw such a time. A server writes the hour by its own clock, the browser by the reader's, and
 * React throws away a page whose words differ from the ones it works out (#418, BUG-128).
 */
export function useOwnClock(locale: Locale): OwnClock | null {
  return useTakenOver() ? { full: (iso) => inOwnClock(iso, locale), dayTime: (iso) => inOwnDayTime(iso, locale) } : null;
}
