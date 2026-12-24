/**
 * When a `Retry-After` says to come back (RFC 9110 §10.2.3): a whole number of seconds from `now`, or an HTTP date.
 * An instant in milliseconds, or null for a value that is neither.
 */
export function retryAfterAt(value: string, now: number): number | null {
  const trimmed = value.trim();
  const at = /^\d{1,9}$/.test(trimmed) ? now + Number(trimmed) * 1000 : Date.parse(trimmed);
  return Number.isFinite(at) ? at : null;
}
