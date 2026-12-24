import 'server-only';

import { fail, isFailure, readFailed, type Failure } from '@/lib/action-result';
import { grantHolds, readGrant } from '@/lib/portability';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { isDoorOpenFor } from '@/lib/templates/content-repost/door-trials';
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

/** What disconnecting this account takes with it: its publications, those of a Page's Instagram account, which goes with it, and what Google may end with a channel. */
export async function leavingWithAccount(orgId: string, accountId: string): Promise<Leaving | Failure> {
  const leaving = await accountsLeavingWith(orgId, accountId);
  if (!leaving) return fail('err.unexpected');
  const [counted, endsExport] = await Promise.all([unendedRowsOf(orgId, leaving).then((rows) => tally(orgId, rows)), holdsExport(orgId, accountId)]);
  return isFailure(counted) || !endsExport ? counted : { ...counted, endsExport };
}

/**
 * Whether Google also hands the videos of this account's channel over (ADR-215): that permission stands apart here, and
 * Google may end it with the connection. Read only where that way is open, and unread it is not said.
 */
async function holdsExport(orgId: string, accountId: string): Promise<boolean> {
  if (!isDoorOpenFor(orgId, 'automatic')) return false;
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from('publishing_accounts').select('external_id').eq('org_id', orgId).eq('id', accountId).eq('platform', 'youtube').maybeSingle();
  if (error) console.error(`[publishing] the channel of an account could not be read: ${error.code ?? ''} ${error.message}`);
  if (!data) return false;
  const grant = await readGrant(orgId, data.external_id);
  return grant !== null && !isFailure(grant) && grantHolds(grant, Date.now());
}

/** What removing this engine connection takes with it: the publications of its runs. */
export async function leavingWithConnection(orgId: string, connectionId: string): Promise<Leaving | Failure> {
  return tally(orgId, await unendedRowsOfConnection(orgId, connectionId));
}
