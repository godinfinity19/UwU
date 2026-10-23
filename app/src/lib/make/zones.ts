/**
 * ── Where Make lives ─────────────────────────────────────────────────────────
 *
 * Make serves its API from one host per zone, and every organization belongs
 * to exactly one zone. These are the six production zones Make's own API
 * reference lists (developers.make.com → "Make API structure" and the
 * Organizations reference's server list, read 2026-10-23).
 *
 * This list is the allowlist: a Make API token is sent to these hosts and to
 * no other, whatever address a request claims (`lib/make/adapter.ts`).
 *
 * Client-safe on purpose — no imports. The connect form renders the same list
 * as a choice, so a person picks their zone instead of typing a URL.
 */
export const MAKE_ZONES = [
  'eu1.make.com',
  'eu2.make.com',
  'us1.make.com',
  'us2.make.com',
  'eu1.make.celonis.com',
  'us1.make.celonis.com',
] as const;

export type MakeZone = (typeof MAKE_ZONES)[number];

const ZONE_SET: ReadonlySet<string> = new Set(MAKE_ZONES);

export function isMakeZone(host: string): host is MakeZone {
  return ZONE_SET.has(host);
}

/** The base URL stored for a Make connection — the zone's origin, nothing after it. */
export function makeZoneUrl(zone: MakeZone): string {
  return `https://${zone}`;
}
