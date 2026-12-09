import 'server-only';

import { fail, isFailure, readFailed, type Failure } from '@/lib/action-result';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { PublishingPlatform } from '@/types/db';

import { accountsLeavingWith } from './accounts';
import { channelFor, keptAsStory } from './channels';
import type { Leaving } from './leaving-words';
import { unendedRowsOf, unendedRowsOfConnection, type UnendedRow } from './publications';

/**
 * ── What a removal takes with it, for its window (W-170) ─────────────────────
 *
 * Removing a publishing account or an engine connection deletes the publications that have not ended with it (0020's
 * and 0016's cascades). Its window says so before anyone presses: how many publications waiting here for their time
 * are cancelled, never to be sent, and how many a platform holds for later (a Page Reel Meta scheduled) and so still
 * publishes, since nothing here can call it off once the row is gone. What is on its way is not counted: a removal
 * does not stop it.
 */

/** Each account's platform, read once for the rows a removal takes. */
async function platformsOf(orgId: string, rows: readonly UnendedRow[]): Promise<ReadonlyMap<string, PublishingPlatform> | Failure> {
  const ids = [...new Set(rows.map((row) => row.account_id))];
  if (ids.length === 0) return new Map();
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('publishing_accounts').select('id, platform').eq('org_id', orgId).in('id', ids);
  if (error) return readFailed('publishing', 'publishing_accounts', error);
  return new Map(((data ?? []) as Array<{ id: string; platform: PublishingPlatform }>).map((account) => [account.id, account.platform]));
}

/** Whether a publication waiting for its time is held by its platform, which publishes it at that time by itself. */
function heldByPlatform(row: UnendedRow, platform: PublishingPlatform | undefined): boolean {
  if (!platform || row.external_id === null) return false;
  return channelFor(platform, keptAsStory(row.options))?.holds === 'platform';
}

async function tally(orgId: string, rows: readonly UnendedRow[] | Failure): Promise<Leaving | Failure> {
  if (isFailure(rows)) return rows;
  const waiting = rows.filter((row) => row.status === 'scheduled');
  const platforms = await platformsOf(orgId, waiting);
  if (isFailure(platforms)) return platforms;
  const atPlatform = waiting.filter((row) => heldByPlatform(row, platforms.get(row.account_id))).length;
  return { cancelled: waiting.length - atPlatform, atPlatform };
}

/** What disconnecting this account takes with it: its publications, and those of a Page's Instagram account, which goes with it. */
export async function leavingWithAccount(orgId: string, accountId: string): Promise<Leaving | Failure> {
  const leaving = await accountsLeavingWith(orgId, accountId);
  if (!leaving) return fail('err.unexpected');
  return tally(orgId, await unendedRowsOf(orgId, leaving));
}

/** What removing this engine connection takes with it: the publications of its runs. */
export async function leavingWithConnection(orgId: string, connectionId: string): Promise<Leaving | Failure> {
  return tally(orgId, await unendedRowsOfConnection(orgId, connectionId));
}
