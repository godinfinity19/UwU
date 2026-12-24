/**
 * What Google's Data Portability pages allow an export (developers.google.com/data-portability/user-guide, `methods`
 * and `time-based`, read 2026-12-24), in one place for what decides and what records.
 */

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

/** The next export of the same videos may be asked for a day after the last. */
export const BETWEEN_EXPORTS_MS = DAY_MS;
/** The signed addresses of a complete export end six hours after they were given. */
export const ADDRESSES_LAST_MS = 6 * HOUR_MS;
/** An export takes seven days at most. */
export const JOB_LASTS_MS = 7 * DAY_MS;
/** A failed export may be tried again three times (0049 holds the same number). */
export const TRIES_MAX = 3;
/** How an export stands may be asked every 5 to 60 minutes. */
export const LOOK_SOONEST_MS = 5 * MINUTE_MS;
export const LOOK_LATEST_MS = HOUR_MS;

const DATA_KEPT_MS = 14 * DAY_MS;

/** When Google lets a job's data go: counted from the job's start, since its page names 14 days and no beginning. */
export const dataEndMs = (jobAt: string): number => Date.parse(jobAt) + DATA_KEPT_MS;

/** An instant as the database keeps it. */
export const iso = (ms: number): string => new Date(ms).toISOString();
