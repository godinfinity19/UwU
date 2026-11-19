/**
 * ── The schedule's wheels, as values (ADR-124) ───────────────────────────────
 *
 * The time a clip goes out is picked on four wheels (the date, the hour, the minute, morning or evening), and the
 * draft keeps it as the `datetime-local` form (`YYYY-MM-DDTHH:mm` in the person's own clock, `draft.ts`). This turns
 * one into the other. Minutes come in fives, the way a schedule is set; a time typed between two fives reads as the
 * five before it. Pure: the wheel's drawing is `schedule-wheel.tsx`.
 */

export const MINUTE_STEP = 5;

export type Period = 'am' | 'pm';

/** The four wheels' values: the date as `YYYY-MM-DD`, the hour on a twelve-hour clock, the minute, the half of the day. */
export type WheelParts = {
  readonly day: string;
  readonly hour: string;
  readonly minute: string;
  readonly period: Period;
};

const two = (value: number): string => String(value).padStart(2, '0');

/** A local date-time as the four wheels show it; null for anything that is not one. */
export function partsOf(local: string): WheelParts | null {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!match) return null;
  const [, day = '', hours = '0', minutes = '0'] = match;
  const hour24 = Number(hours);
  const minute = Math.floor(Number(minutes) / MINUTE_STEP) * MINUTE_STEP;
  return { day, hour: String(((hour24 + 11) % 12) + 1), minute: two(minute), period: hour24 < 12 ? 'am' : 'pm' };
}

/** The four wheels back as the draft keeps a time. */
export function localOf(parts: WheelParts): string {
  const twelve = Number(parts.hour) % 12;
  const hour24 = parts.period === 'pm' ? twelve + 12 : twelve;
  return `${parts.day}T${two(hour24)}:${parts.minute}`;
}

/** A date as `YYYY-MM-DD` in the person's own clock. */
export function dayOf(ms: number): string {
  const at = new Date(ms);
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}

/** The days a schedule may fall on: today to the window's last day, in the person's own clock. */
export function scheduleDays(nowMs: number, maxAheadMs: number): string[] {
  const days: string[] = [];
  const last = dayOf(nowMs + maxAheadMs);
  const cursor = new Date(nowMs);
  cursor.setHours(12, 0, 0, 0);
  for (let guard = 0; guard < 400; guard += 1) {
    const day = dayOf(cursor.getTime());
    days.push(day);
    if (day === last) break;
    cursor.setDate(cursor.getDate() + 1);
  }
  return days;
}

/** The minutes the minute wheel offers: every five. */
export const MINUTES: readonly string[] = Array.from({ length: 60 / MINUTE_STEP }, (_, index) => two(index * MINUTE_STEP));

/** The hours the hour wheel offers: one to twelve. */
export const HOURS: readonly string[] = Array.from({ length: 12 }, (_, index) => String(index + 1));
