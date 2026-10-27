/**
 * How fresh a connection's last recorded check is (W-40, ADR-091 as amended).
 * The health check asks every engine each minute but records an unchanged
 * answer only once a quarter of an hour, so a steady installation costs the
 * database little and a card can still say truthfully when it was last
 * checked. Framework-free and client-safe: the card and the check read it.
 */

/** The health check records a check at least this often, even when nothing changed. */
export const CHECK_RECORD_EVERY_MS = 15 * 60_000

/** Two missed records: past this, the checks themselves have stopped and the card says so. */
export const CHECKS_LATE_AFTER_MS = 2 * CHECK_RECORD_EVERY_MS

/** An open page that has heard nothing for this long re-reads once, so its times stay true. */
export const QUIET_REFRESH_MS = CHECK_RECORD_EVERY_MS

export type CheckFreshness = 'never' | 'current' | 'late'

/* `!(age < limit)` rather than `age >= limit`, so a time that cannot be read counts as old */
const isOlderThan = (iso: string, limitMs: number, now: number): boolean => !(now - Date.parse(iso) < limitMs)

/** Whether an unchanged answer should be recorded now: never recorded, or recorded a quarter of an hour ago. */
export function isCheckRecordDue(lastCheckedAt: string | null, now: number): boolean {
  return lastCheckedAt === null || isOlderThan(lastCheckedAt, CHECK_RECORD_EVERY_MS, now)
}

/** What a card says about a connection's last recorded check. */
export function checkFreshness(lastCheckedAt: string | null, now: number): CheckFreshness {
  if (lastCheckedAt === null) return 'never'
  return isOlderThan(lastCheckedAt, CHECKS_LATE_AFTER_MS, now) ? 'late' : 'current'
}
