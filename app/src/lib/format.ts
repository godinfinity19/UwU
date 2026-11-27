import { type Locale, DEFAULT_LOCALE, NUMERALS, tagOf } from '@/lib/i18n';
import { nowInstant, TZ } from '@/lib/now';
import { isolate } from '@/lib/text';

/**
 * Every formatter here is pure and clock-free — it reads the pinned request
 * instant, never Date.now() directly.
 *
 * All of them are `Intl`-backed and take a locale. This one file decides whether
 * the numbers read as native or as translated, so it is the only place in the
 * product that is allowed to know about digit shapes, separators, or the word
 * order of a relative time.
 *
 * Numerals are pinned to `latn` (see `i18n.ts`): a dashboard aligns figures in
 * columns with `tabular-nums`, and the Arabic-Indic digits in these faces do not
 * carry tabular metrics. Prose may use Arabic-Indic; data never does.
 */

/* Intl objects are expensive to construct and are created per (locale, kind).
   Memoised so a table of 200 rows builds one formatter, not 200. */
function memo<T>(build: (locale: Locale) => T): (locale: Locale) => T {
  const cache = new Map<Locale, T>();
  return (locale) => {
    let hit = cache.get(locale);
    if (hit === undefined) {
      hit = build(locale);
      cache.set(locale, hit);
    }
    return hit;
  };
}

const numberFmt = memo((l) => new Intl.NumberFormat(tagOf(l), { numberingSystem: NUMERALS }));
const compactFmt = memo(
  (l) =>
    new Intl.NumberFormat(tagOf(l), {
      numberingSystem: NUMERALS,
      notation: 'compact',
      maximumFractionDigits: 1,
    }),
);
const dayFmt = memo(
  (l) => new Intl.DateTimeFormat(tagOf(l), { month: 'short', day: 'numeric', timeZone: TZ, numberingSystem: NUMERALS }),
);
const dayYearFmt = memo(
  (l) =>
    new Intl.DateTimeFormat(tagOf(l), {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: TZ,
      numberingSystem: NUMERALS,
    }),
);
const weekdayFmt = memo(
  (l) => new Intl.DateTimeFormat(tagOf(l), { weekday: 'long', timeZone: TZ, numberingSystem: NUMERALS }),
);
const weekdayShortFmt = memo(
  (l) => new Intl.DateTimeFormat(tagOf(l), { weekday: 'short', timeZone: TZ, numberingSystem: NUMERALS }),
);
const monthFmt = memo(
  (l) => new Intl.DateTimeFormat(tagOf(l), { month: 'long', year: 'numeric', timeZone: TZ, numberingSystem: NUMERALS }),
);
const clockFmt = memo(
  (l) =>
    new Intl.DateTimeFormat(tagOf(l), {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: TZ,
      numberingSystem: NUMERALS,
    }),
);
/* `ar-EG` counts in Arabic-Indic digits by default, and every other figure on the page is Western (NUMERALS) —
   so "changed ٣٥ min ago" sat beside "11:15". The digits go in the tag (`-u-nu-latn`): TypeScript's
   `RelativeTimeFormatOptions` does not declare `numberingSystem`, though the runtimes accept it. */
const relFmt = memo((l) => new Intl.RelativeTimeFormat(`${tagOf(l)}-u-nu-${NUMERALS}`, { numeric: 'auto', style: 'short' }));

/* ── numbers ───────────────────────────────────────────────────────────────── */

/** 458_000 → "458K" · 1_000_000 → "1M" */
export function compact(n: number, locale: Locale = DEFAULT_LOCALE): string {
  return compactFmt(locale).format(n);
}

/** 457_900 → "457,900" */
export function group(n: number, locale: Locale = DEFAULT_LOCALE): string {
  return numberFmt(locale).format(Math.round(n));
}

/**
 * A signed number is isolated at the source, because the sign is the one thing
 * that reliably breaks when it is not.
 *
 * `+` (U+002B) and `−` (U+2212) are both bidi class ES. Sitting at the head of a
 * string there is no European number to their left, so UAX#9 rule W4 cannot fold
 * them into the digits: W6 demotes the sign to ON and N1 then resolves it to R
 * from its surroundings. The digits end up one embedding level deeper than the
 * sign, and reordering puts the sign on the far side of them — `+3` renders as
 * `3+` in Arabic. Wrapping the run in FSI…PDI (U+2068…U+2069) makes it a single
 * isolated LTR run (`isolate`, `lib/text.ts`), so the sign stays attached wherever
 * the string is dropped.
 *
 * Doing it here rather than at the call sites is deliberate: there is no way to
 * use these two functions incorrectly, and no future caller has to know the rule.
 */

/** 16.4 → "+16.4%" · -4.1 → "−4.1%" (true minus sign, not a hyphen) */
export function signedPct(n: number, digits = 1): string {
  if (n === 0) return '0%';
  const v = Math.abs(n).toFixed(digits).replace(/\.0$/, '');
  return isolate(`${n > 0 ? '+' : '−'}${v}%`);
}

export function signed(n: number): string {
  if (n === 0) return '0';
  return isolate(`${n > 0 ? '+' : '−'}${Math.abs(n)}`);
}

export function pct(n: number, digits = 0): string {
  return `${n.toFixed(digits)}%`;
}

/** money, in the currency the user picked in the chrome */
export function money(amount: number, currency: 'USD' | 'EGP', locale: Locale = DEFAULT_LOCALE): string {
  return new Intl.NumberFormat(tagOf(locale), {
    style: 'currency',
    currency,
    numberingSystem: NUMERALS,
    maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
  }).format(amount);
}

/* ── durations ─────────────────────────────────────────────────────────────── */

/**
 * 2_910 → "48:30" · 95 → "1:35"
 *
 * Always rendered LTR, even inside an RTL page: a timecode is a fixed
 * left-to-right notation and mirroring it makes it unreadable. Callers pair
 * this with the `.ltr-num` utility.
 */
export function duration(totalSec: number): string {
  const h = Math.floor(totalSec / 3_600);
  const m = Math.floor((totalSec % 3_600) / 60);
  const s = Math.floor(totalSec % 60);
  const mm = h > 0 ? String(m).padStart(2, '0') : String(m);
  return `${h > 0 ? `${h}:` : ''}${mm}:${String(s).padStart(2, '0')}`;
}

/** a span, as a timecode range — "12:04 → 14:09" */
export function span(startSec: number, endSec: number): string {
  return `${duration(startSec)} → ${duration(endSec)}`;
}

export function ms(n: number): string {
  return n < 1_000 ? `${n}ms` : `${(n / 1_000).toFixed(n < 10_000 ? 1 : 0)}s`;
}

/* ── lengths and sizes, in words ───────────────────────────────────────────── */

/* Intl names the units in each language — "دقيقتان", "ميغابايت" — and joins them with the language's own "and"
   (`ListFormat` of the unit type), so no sentence of ours has to know Arabic's plural forms. */
const unitFmt = (unit: string, digits: number) =>
  memo(
    (l) =>
      new Intl.NumberFormat(tagOf(l), {
        style: 'unit',
        unit,
        unitDisplay: 'long',
        numberingSystem: NUMERALS,
        maximumFractionDigits: digits,
      }),
  );
const minutesFmt = unitFmt('minute', 0);
const secondsFmt = unitFmt('second', 0);
const unitListFmt = memo((l) => new Intl.ListFormat(tagOf(l), { type: 'unit', style: 'narrow' }));

const SECONDS_PER_MINUTE = 60;

/** 85.4 → "1 minute 25 seconds" · "دقيقة و25 ثانية": a length in words, to the nearest second. */
export function lengthInWords(totalSec: number, locale: Locale = DEFAULT_LOCALE): string {
  const whole = Math.max(0, Math.round(totalSec));
  const minutes = Math.floor(whole / SECONDS_PER_MINUTE);
  const seconds = whole % SECONDS_PER_MINUTE;
  const parts: string[] = [];
  if (minutes > 0) parts.push(minutesFmt(locale).format(minutes));
  if (seconds > 0 || minutes === 0) parts.push(secondsFmt(locale).format(seconds));
  return unitListFmt(locale).format(parts);
}

/** Decimal, as the media service counts a file (`megabytes = size / 1e6`), largest first. */
const SIZE_UNITS = [
  { bytes: 1e9, format: unitFmt('gigabyte', 1) },
  { bytes: 1e6, format: unitFmt('megabyte', 1) },
  { bytes: 1e3, format: unitFmt('kilobyte', 0) },
] as const;
const bytesFmt = unitFmt('byte', 0);

/** 18_430_000 → "18.4 megabytes" · "18.4 ميغابايت": a file's size in words. */
export function fileSize(bytes: number, locale: Locale = DEFAULT_LOCALE): string {
  const size = Math.max(0, bytes);
  const scale = SIZE_UNITS.find((step) => size >= step.bytes);
  return scale ? scale.format(locale).format(size / scale.bytes) : bytesFmt(locale).format(size);
}

/* ── relative time ─────────────────────────────────────────────────────────── */

/** ISO → hours between then and the pinned instant (positive for the past) */
export function hoursSince(iso: string): number {
  return (nowInstant().getTime() - new Date(iso).getTime()) / 3_600_000;
}

/** picks the largest unit that keeps the number small, then lets Intl word it */
function relative(hours: number, locale: Locale): string {
  const f = relFmt(locale);
  const abs = Math.abs(hours);
  if (abs < 1 / 60) return f.format(0, 'second');
  if (abs < 1) return f.format(Math.round(-hours * 60), 'minute');
  if (abs < 48) return f.format(-Math.round(hours), 'hour');
  return f.format(-Math.round(hours / 24), 'day');
}

/** ISO → "قبل ساعتين" / "2 hr. ago" */
export function since(iso: string, locale: Locale = DEFAULT_LOCALE): string {
  return relative(hoursSince(iso), locale);
}

/** ISO → "خلال ٣ ساعات" / "in 3 hr." */
export function until(iso: string, locale: Locale = DEFAULT_LOCALE): string {
  return relative(hoursSince(iso), locale);
}

/** a bare magnitude with no direction — for dense table cells */
export function elapsedShort(hours: number): string {
  const abs = Math.abs(hours);
  if (abs < 1 / 60) return '—';
  if (abs < 1) return `${Math.round(abs * 60)}m`;
  if (abs < 48) return `${Math.round(abs)}h`;
  return `${Math.round(abs / 24)}d`;
}

/* ── dates ─────────────────────────────────────────────────────────────────── */

export function shortDate(iso: string, locale: Locale = DEFAULT_LOCALE): string {
  return dayFmt(locale).format(new Date(iso));
}
export function fullDate(iso: string, locale: Locale = DEFAULT_LOCALE): string {
  return dayYearFmt(locale).format(new Date(iso));
}
export function clock(iso: string, locale: Locale = DEFAULT_LOCALE): string {
  return clockFmt(locale).format(new Date(iso));
}
export function weekday(iso: string, locale: Locale = DEFAULT_LOCALE): string {
  return weekdayFmt(locale).format(new Date(iso));
}
export function monthTitle(d: Date, locale: Locale = DEFAULT_LOCALE): string {
  return monthFmt(locale).format(d);
}

/* No `timeZone`: the reader's own clock, built where it is read. */
const ownClockFmt = memo(
  (l) =>
    new Intl.DateTimeFormat(tagOf(l), {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZoneName: 'short',
      numberingSystem: NUMERALS,
    }),
);

/**
 * An instant in the reader's own clock, the clock named ("Fri 20 Nov, 18:30 GMT+2"): for a time a person chose in a
 * `datetime-local` field, which is their own clock and not the product's pinned zone (`TZ`). Client-only: a server
 * has no reader's clock, so it is never rendered there.
 */
export function inOwnClock(iso: string, locale: Locale = DEFAULT_LOCALE): string {
  return ownClockFmt(locale).format(new Date(iso));
}

const ownDayTimeFmt = memo(
  (l) => new Intl.DateTimeFormat(tagOf(l), { weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false, numberingSystem: NUMERALS }),
);

/**
 * An instant in the reader's own clock as its day and time ("Fri 18:30"): for a list of times beside one that names the
 * clock in full (`inOwnClock`), as a timeline of stories is. Client-only, as `inOwnClock` is.
 */
export function inOwnDayTime(iso: string, locale: Locale = DEFAULT_LOCALE): string {
  return ownDayTimeFmt(locale).format(new Date(iso));
}

/** wall-clock hour 0–23 in the owner's timezone, for bucketing */
export function hourIn(iso: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { hour: '2-digit', hour12: false, timeZone: TZ }).formatToParts(
    new Date(iso),
  );
  return Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
}

/** weekday index in the owner's timezone, 0 = Sunday */
export function weekdayIn(iso: string): number {
  const name = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: TZ }).format(new Date(iso));
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(name);
}

/** YYYY-MM-DD in the owner's timezone — the key a calendar cell is bucketed by */
export function dayKeyIn(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  const p = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: TZ,
  }).format(d);
  return p;
}

/**
 * Seven weekday labels starting Saturday — the Egyptian week.
 *
 * Built from Intl rather than typed out, so switching locale relabels the
 * calendar and the heat-map without touching either component.
 */
export function weekdayLabels(locale: Locale = DEFAULT_LOCALE): string[] {
  const f = weekdayShortFmt(locale);
  // 2026-07-25 is a Saturday
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2026, 6, 25 + i, 12))));
}

export function currentMonth(locale: Locale = DEFAULT_LOCALE): string {
  return monthTitle(nowInstant(), locale);
}

export { nowInstant, TZ };
