import 'server-only';

import { readFailed, type Failure } from '@/lib/action-result';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { PublicationStatus, PublishingPlatform } from '@/types/db';

import { inPlatformOrder, type PublishedByRun, type RunPublished } from './published';

/**
 * ── Where each run's clips went, for a list of videos (ADR-148) ──────────────
 *
 * The History tab shows a video by where its clips went: the platforms they are up on, the ones they are on their
 * way to, and whether a publication failed, which is what asks for the person's review. Read once with the page from
 * the organisation's newest publications and its accounts, never a token or a platform's id.
 */

/** How many publications are read, the newest first: more than the videos a list shows will ever have. */
export const PUBLICATIONS_READ = 1000;

const WENT: ReadonlySet<PublicationStatus> = new Set(['published', 'draft']);
const WAITING: ReadonlySet<PublicationStatus> = new Set(['scheduled', 'uploading', 'processing', 'testing']);

type Row = { readonly run_id: string; readonly account_id: string; readonly status: PublicationStatus };
type Tally = { went: Set<PublishingPlatform>; waiting: Set<PublishingPlatform>; failed: number };

/** Each run's publications folded into where its clips went; a publication of an account no longer kept counts nowhere. */
function publishedByRun(rows: readonly Row[], platformOf: ReadonlyMap<string, PublishingPlatform>): PublishedByRun {
  const tallies = new Map<string, Tally>();
  for (const row of rows) {
    const tally = tallies.get(row.run_id) ?? { went: new Set(), waiting: new Set(), failed: 0 };
    tallies.set(row.run_id, tally);
    const platform = platformOf.get(row.account_id);
    if (row.status === 'failed') tally.failed += 1;
    else if (platform && WENT.has(row.status)) tally.went.add(platform);
    else if (platform && WAITING.has(row.status)) tally.waiting.add(platform);
  }
  const byRun: Record<string, RunPublished> = {};
  for (const [runId, tally] of tallies) {
    const waiting = new Set([...tally.waiting].filter((platform) => !tally.went.has(platform)));
    byRun[runId] = { went: inPlatformOrder(tally.went), waiting: inPlatformOrder(waiting), failed: tally.failed };
  }
  return byRun;
}

/** Where the clips of an organisation's runs went, by run. */
export async function readPublishedByRun(orgId: string): Promise<PublishedByRun | Failure> {
  const admin = createSupabaseAdminClient();
  const [publications, accounts] = await Promise.all([
    admin.from('publications').select('run_id, account_id, status').eq('org_id', orgId).order('updated_at', { ascending: false }).limit(PUBLICATIONS_READ),
    admin.from('publishing_accounts').select('id, platform').eq('org_id', orgId),
  ]);
  if (publications.error) return readFailed('publishing', 'publications', publications.error);
  if (accounts.error) return readFailed('publishing', 'publishing_accounts', accounts.error);
  const platformOf = new Map(((accounts.data ?? []) as { id: string; platform: PublishingPlatform }[]).map((account) => [account.id, account.platform]));
  return publishedByRun((publications.data ?? []) as Row[], platformOf);
}
