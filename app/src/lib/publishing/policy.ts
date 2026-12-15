import 'server-only';

import { z } from 'zod';

import type { PublishingPlatform } from '@/types/db';

import type { PlatformError } from './platform-error';

/**
 * ── Each platform's policy, in one record (ADR-140, ADR-158) ─────────────────
 *
 * When a platform refuses for a limit: how it says when it may be asked again, and the limits its own pages state,
 * each with the page it was read on and the day. A refusal for a limit carries the time the platform named, or the
 * end of the window its page states (`limited`, called by every platform's error reader); a publication the control
 * plane holds waits for that time once instead of failing, and a person's own send is told at once (`waitUntil`,
 * the held send's settling in `channels/shared.ts`). What every platform shares is stated where it lives: a read is
 * tried again after a network failure and a write never is (`platform-http.ts`, `lib/meta/graph.ts`), and a
 * request's accounts go three at a time (`lib/net/lanes.ts`). Facebook and Instagram are one API, Meta's Graph, and
 * keep one record. The pages' words are in `docs/research/platform-limits.md`.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** A header a refusal for a limit may name a time in, and how its value is written. */
export type ComeBackSign =
  /** RFC 9110 §10.2.3: a whole number of seconds to wait, or an HTTP date */
  | { readonly header: 'retry-after'; readonly form: 'seconds-or-date' }
  /** a date: when the window that refused the call begins again (Vimeo) */
  | { readonly header: 'x-ratelimit-reset' | 'x-actionlimit-reset'; readonly form: 'date' }
  /** Meta's usage, JSON by business id, each entry's `estimated_time_to_regain_access` in minutes */
  | { readonly header: 'x-business-use-case-usage'; readonly form: 'meta-usage' };

/** A limit as the platform's own page states it, kept under the code or reason its refusal names. */
export type PlatformCap = {
  /** how many its page allows in the window, when the page says */
  readonly count?: number;
  /** whose calls or posts are counted */
  readonly per: 'project' | 'app' | 'page' | 'account' | 'token' | 'user';
  /** when it frees again: a window from the refusal, or Google's daily reset at midnight Pacific */
  readonly frees?: number | 'pacific-midnight';
  /** the header that names this limit's own window end, read before `frees` */
  readonly header?: ComeBackSign;
  /** the page it was read on, and the day */
  readonly source: string;
  readonly read: string;
};

export type PlatformPolicy = {
  /** headers any refusal for a limit may name a time in, read in this order */
  readonly comeBack: readonly ComeBackSign[];
  /** the limits its pages state, by the code or reason its refusal names */
  readonly caps: Readonly<Record<string, PlatformCap>>;
};

/** The APIs our platforms are reached through: one error reader each. */
export type PolicyFamily = 'meta' | 'google' | 'tiktok' | 'x' | 'vimeo' | 'pinterest' | 'snapchat';

const RETRY_AFTER = { header: 'retry-after', form: 'seconds-or-date' } as const;
const READ = '2026-12-10';
const META_RATE = 'https://developers.facebook.com/docs/graph-api/overview/rate-limiting/';
const INSTAGRAM_PUBLISHING = 'https://developers.facebook.com/documentation/instagram-platform/content-publishing';
const YOUTUBE_QUOTA = 'https://developers.google.com/youtube/data/determine_quota_cost';
const TIKTOK_DIRECT_POST = 'https://developers.tiktok.com/doc/content-posting-api-reference-direct-post';
const VIMEO_RATE = 'https://developer.vimeo.com/guidelines/rate-limiting';

export const PLATFORM_POLICY = {
  // a Page token and Instagram are counted under Meta's business use case limits, whose header names the wait;
  // both those and the platform limits count calls over a rolling hour. Every code Meta names for a limit is here,
  // and its error reader takes these codes as its limits (`lib/meta/graph.ts`)
  meta: {
    comeBack: [RETRY_AFTER, { header: 'x-business-use-case-usage', form: 'meta-usage' }],
    caps: {
      // the platform's limits: the app's, the person's, the Page's, and a custom one
      '4': { per: 'app', frees: HOUR, source: META_RATE, read: READ },
      '17': { per: 'user', frees: HOUR, source: META_RATE, read: READ },
      '32': { per: 'page', frees: HOUR, source: META_RATE, read: READ },
      '613': { per: 'app', frees: HOUR, source: META_RATE, read: READ },
      // the business use case limits publishing meets: the Page calls of a Page or system user token, and Instagram's
      '80001': { per: 'page', frees: HOUR, source: META_RATE, read: READ },
      '80002': { per: 'account', frees: HOUR, source: META_RATE, read: READ },
      // Instagram's posts published through the API in a 24-hour moving period, 100 on its publishing page (50 where
      // the page speaks of carousels); the code is 9, subcode 2207042, on Instagram's error codes page
      // (https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/error-codes)
      '9': { count: 100, per: 'account', frees: DAY, source: INSTAGRAM_PUBLISHING, read: READ },
    },
  },
  google: {
    comeBack: [RETRY_AFTER],
    caps: {
      // every daily quota resets at midnight Pacific, the uploads' own bucket among them (since 2026-06-01, 100 a
      // day for the whole project)
      quotaExceeded: { per: 'project', frees: 'pacific-midnight', source: YOUTUBE_QUOTA, read: READ },
      dailyLimitExceeded: { per: 'project', frees: 'pacific-midnight', source: YOUTUBE_QUOTA, read: READ },
    },
  },
  tiktok: {
    comeBack: [RETRY_AFTER],
    caps: {
      // the publishing init's six a minute for each token; TikTok counts every endpoint over a sliding minute
      rate_limit_exceeded: { count: 6, per: 'token', frees: MINUTE, source: TIKTOK_DIRECT_POST, read: READ },
      spam_risk_too_many_posts: { per: 'account', frees: DAY, source: TIKTOK_DIRECT_POST, read: READ },
    },
  },
  // X sends `retry-after` on every 429, for its 1-second, 15-minute and 24-hour windows alike
  x: { comeBack: [RETRY_AFTER], caps: {} },
  vimeo: {
    comeBack: [RETRY_AFTER],
    caps: {
      '9000': { per: 'user', frees: MINUTE, header: { header: 'x-ratelimit-reset', form: 'date' }, source: VIMEO_RATE, read: READ },
      '10050': { per: 'user', header: { header: 'x-actionlimit-reset', form: 'date' }, source: VIMEO_RATE, read: READ },
      '10052': { per: 'user', frees: DAY, header: { header: 'x-actionlimit-reset', form: 'date' }, source: VIMEO_RATE, read: READ },
    },
  },
  // Pinterest's limits are by category and its refusal names none; its reset header's unit is not stated
  pinterest: { comeBack: [RETRY_AFTER], caps: {} },
  // Snap states no limits on the pages read
  snapchat: { comeBack: [RETRY_AFTER], caps: {} },
} as const satisfies Record<PolicyFamily, PlatformPolicy>;

/** The API each platform is reached through, so a new platform does not compile until it has a policy. */
export const POLICY_FAMILY = {
  facebook: 'meta',
  instagram: 'meta',
  youtube: 'google',
  tiktok: 'tiktok',
  snapchat: 'snapchat',
  x: 'x',
  pinterest: 'pinterest',
  vimeo: 'vimeo',
} as const satisfies Record<PublishingPlatform, PolicyFamily>;

// ── reading the time a refusal names ─────────────────────────────────────────

function dateAt(value: string): number | null {
  const at = Date.parse(value.trim());
  return Number.isFinite(at) ? at : null;
}

/** RFC 9110 §10.2.3: a whole number of seconds from now, or an HTTP date. */
function retryAfterAt(value: string, now: number): number | null {
  const trimmed = value.trim();
  return /^\d{1,9}$/.test(trimmed) ? now + Number(trimmed) * 1000 : dateAt(trimmed);
}

/** Meta's header holds up to 32 entries per business; what is read of each is its wait. */
const metaUsage = z.record(
  z.string().max(64),
  z.array(z.object({ estimated_time_to_regain_access: z.number().finite().optional() })).max(32),
);

/** The longest wait any entry of Meta's usage names, from now; none when every entry says it is not throttled. */
function metaRegainAt(value: string, now: number): number | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return null;
  }
  const usage = metaUsage.safeParse(parsed);
  if (!usage.success) return null;
  const minutes = Object.values(usage.data)
    .flat()
    .map((entry) => entry.estimated_time_to_regain_access ?? 0)
    .filter((wait) => wait > 0);
  return minutes.length > 0 ? now + Math.max(...minutes) * MINUTE : null;
}

const READERS: Record<ComeBackSign['form'], (value: string, now: number) => number | null> = {
  'seconds-or-date': retryAfterAt,
  date: dateAt,
  'meta-usage': metaRegainAt,
};

/** The first time the headers name, read in the signs' order. */
function namedAt(signs: readonly ComeBackSign[], headers: Headers, now: number): number | null {
  for (const sign of signs) {
    const value = headers.get(sign.header);
    const at = value === null ? null : READERS[sign.form](value, now);
    if (at !== null) return at;
  }
  return null;
}

const PACIFIC = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
});

/** How far Pacific Time's clocks are from UTC at an instant: −8 hours in winter, −7 in summer. */
function pacificOffset(at: number): number {
  const parts = Object.fromEntries(PACIFIC.formatToParts(new Date(at)).map((part) => [part.type, Number(part.value)]));
  const wall = Date.UTC(parts.year ?? 0, (parts.month ?? 1) - 1, parts.day ?? 1, parts.hour ?? 0, parts.minute ?? 0, parts.second ?? 0);
  return wall - Math.floor(at / 1000) * 1000;
}

/** The next midnight in Pacific Time after `now`, when Google's daily quotas reset. */
export function nextPacificMidnight(now: number): number {
  const wall = new Date(now + pacificOffset(now));
  const midnight = Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate() + 1);
  // the clocks may change between now and then (at 2 a.m., never at midnight): their offset at that midnight counts
  return midnight - pacificOffset(midnight - pacificOffset(now));
}

function freesAt(cap: PlatformCap, now: number): number | null {
  if (cap.frees === undefined) return null;
  return cap.frees === 'pacific-midnight' ? nextPacificMidnight(now) : now + cap.frees;
}

/**
 * A refusal for a limit, with the time the platform may be asked again when it is known: one its answer named (the
 * record's headers, then the limit's own), or the end of the window its page states for the code or reason the
 * refusal names. Every platform's error reader builds its limits here.
 */
export function limited(policy: PlatformPolicy, reason: string | number | null, detail: string, headers: Headers, now: number = Date.now()): PlatformError {
  const cap = reason === null ? undefined : policy.caps[String(reason)];
  const capAt = cap ? (namedAt(cap.header ? [cap.header] : [], headers, now) ?? freesAt(cap, now)) : null;
  const retryAt = namedAt(policy.comeBack, headers, now) ?? capAt;
  return retryAt === null ? { kind: 'limit', detail } : { kind: 'limit', detail, retryAt };
}

// ── a held publication's one wait ────────────────────────────────────────────

/** A platform that names no time is asked again after ten minutes (ADR-139, amendment 1). */
export const UNTIMED_WAIT_MS = 10 * MINUTE;
/** The longest a held publication waits for its platform: Google's daily reset or a 24-hour window, and the spread. */
export const LONGEST_WAIT_MS = 25 * HOUR;
/** Publications that met one limit go out again across five minutes, not all on one (ADR-139: retries are spread). */
export const SPREAD_MS = 5 * MINUTE;
/** A time already past is waited for until the scheduler's next minute. */
const SOONEST_WAIT_MS = MINUTE;

/** A publication's own place in the spread, whole seconds from its id (FNV-1a), the same each time it is asked. */
export function spreadOf(publicationId: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < publicationId.length; index++) {
    hash ^= publicationId.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return (hash % (SPREAD_MS / 1000)) * 1000;
}

export type Wait = {
  readonly publicationId: string;
  /** whether it has waited for its platform once already (its row keeps the limit as its error while it waits) */
  readonly waitedBefore: boolean;
  /** when the platform said it may be asked again, if it said */
  readonly retryAt: number | null;
  readonly now: number;
};

/**
 * When a held publication refused for a limit goes out again, or null when the refusal is told now: it waits once,
 * for the time its platform named or ten minutes when it named none, never sooner than the next minute and never
 * more than a day away, spread by its own id.
 */
export function waitUntil({ publicationId, waitedBefore, retryAt, now }: Wait): number | null {
  if (waitedBefore) return null;
  const until = Math.max(retryAt ?? now + UNTIMED_WAIT_MS, now + SOONEST_WAIT_MS) + spreadOf(publicationId);
  return until - now <= LONGEST_WAIT_MS ? until : null;
}
