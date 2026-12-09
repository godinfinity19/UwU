import 'server-only';

import { isFailure } from '@/lib/action-result';

import { coverOrganisations, dropKeptCovers, keptCoversOf } from './kept-covers';
import { unendedAmong } from './publications';

/**
 * ── Kept covers nobody waits for, let go once a day (ADR-157) ────────────────
 *
 * Every path that ends a publication lets its cover go (ADR-151, `CL-171`); this is the net under them, for a storage
 * call that failed or a removal whose publications could not be read first. Once a day, at its minute, the bucket is
 * listed and a cover whose publication has ended or is gone is let go. A cover kept within the last hour is left: its
 * publication's row may not be written yet. A cover is never let go on a guess, so a list or a read that fails lets
 * nothing go, and the next day tries again. Every cover it finds is one a path should have let go, so the log says so.
 */

/** The sweep's minute, once a day: a quiet hour for the people the product serves. */
const SWEEP_AT_UTC = { hour: 3, minute: 17 } as const;
/** A cover this young is left: its publication's row may not be written yet. */
const GRACE_MS = 60 * 60_000;
/** The most organisations, and the most covers of one, looked at in a day: the rest wait for the next. */
const ORGANISATIONS_MAX = 5_000;
const COVERS_MAX = 5_000;
/** Publications asked about in one read: a hundred ids keep its address a few kilobytes long. */
const IDS_PER_READ = 100;

/** Whether this minute is the sweep's. */
export function coverSweepDue(now: number): boolean {
  const at = new Date(now);
  return at.getUTCHours() === SWEEP_AT_UTC.hour && at.getUTCMinutes() === SWEEP_AT_UTC.minute;
}

/** An organisation's covers nobody waits for, let go; how many. */
async function sweepOrganisation(orgId: string, now: number): Promise<number> {
  const kept = await keptCoversOf(orgId, COVERS_MAX);
  if (!kept) return 0;
  const old = kept.filter((cover) => cover.keptAt !== null && now - cover.keptAt >= GRACE_MS).map((cover) => cover.publicationId);
  let swept = 0;
  for (let from = 0; from < old.length; from += IDS_PER_READ) {
    const asked = old.slice(from, from + IDS_PER_READ);
    const waiting = await unendedAmong(orgId, asked);
    if (isFailure(waiting)) break;
    const unwaited = asked.filter((publicationId) => !waiting.has(publicationId));
    await dropKeptCovers(orgId, unwaited);
    swept += unwaited.length;
  }
  if (swept > 0) console.error(`[publishing] the daily sweep let go ${swept} covers nobody waited for in organisation ${orgId}`);
  return swept;
}

/** At its minute, the kept covers nobody waits for let go, in every organisation; how many. Outside it, nothing. */
export async function sweepKeptCovers({ now }: { readonly now: number }): Promise<number> {
  if (!coverSweepDue(now)) return 0;
  const organisations = await coverOrganisations(ORGANISATIONS_MAX);
  if (!organisations) return 0;
  let swept = 0;
  for (const orgId of organisations) swept += await sweepOrganisation(orgId, now);
  return swept;
}
