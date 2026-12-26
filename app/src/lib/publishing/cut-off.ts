import 'server-only';

import { publishLive } from '@/lib/live/publish';
import { reportServerTrouble } from '@/lib/observability/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { PublicationRow } from '@/types/db';

import { dropKeptCover } from './kept-covers';
import { CUT_OFF } from './reclaim';

/**
 * ── Sends nobody heard the end of, ended (W-90) ──────────────────────────────
 *
 * A publication is `uploading` while the process that claimed it sends its clip, and that process writes how it ended.
 * One that died in the middle, with its server or its Worker, left the row there for good: nothing else reads that
 * state, so a page showed a clip on its way for weeks and nobody was told. Each minute ends such a row, once no sender
 * can still be at it, in words that say what is known: it stopped half way, and the clip may be up. It is never sent
 * again from here: a platform may already hold it, and a second post on X is paid for.
 */

/**
 * How long after its last touch a send has lost its sender. The longest a request lives here is a quarter of that, on
 * our own server (`lib/origin/limits.ts`) and in the Worker's queue alike; a sender still at it past the hour writes
 * its own end over this one.
 */
export const CUT_OFF_AFTER_MS = 60 * 60_000;
/** The most ended in one minute, the longest left first: the rest wait for the next. */
const CUT_OFF_PER_MINUTE = 25;

type LeftSend = Pick<PublicationRow, 'id' | 'org_id' | 'account_id' | 'run_id' | 'clip_number' | 'updated_at'>;

async function leftSends(now: number): Promise<readonly LeftSend[]> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — the minute looks in every organisation, and each row is ended in its own
  const { data, error } = await admin
    .from('publications')
    .select('id, org_id, account_id, run_id, clip_number, updated_at')
    .eq('status', 'uploading')
    .lt('updated_at', new Date(now - CUT_OFF_AFTER_MS).toISOString())
    .order('updated_at')
    .limit(CUT_OFF_PER_MINUTE);
  if (!error) return data;
  console.warn(`[publishing] the sends nobody heard the end of could not be read: ${error.code ?? ''} ${error.message}`);
  return [];
}

/** One of them ended, unless its row was touched since it was read; whether this call ended it. */
async function endSend(send: LeftSend): Promise<boolean> {
  const { data, error } = await createSupabaseAdminClient()
    .from('publications')
    .update({ status: 'failed', error: CUT_OFF })
    .eq('org_id', send.org_id)
    .eq('id', send.id)
    .eq('status', 'uploading')
    .eq('updated_at', send.updated_at)
    .select('id');
  if (error) console.warn(`[publishing] publication ${send.id} was cut off half way, and its row could not be written: ${error.code ?? ''} ${error.message}`);
  if (error || data.length === 0) return false;

  const line = `[publishing] publication ${send.id} was cut off half way and may be up: clip ${send.clip_number} of run ${send.run_id}, to account ${send.account_id}, last touched ${send.updated_at}`;
  reportServerTrouble('publish.failed', line, 'warning', { why: CUT_OFF }, { everyTime: true });
  await dropKeptCover(send.org_id, send.id);
  await publishLive(send.org_id, 'runs');
  return true;
}

/** The sends nobody heard the end of, ended and told of; how many. It never throws: the minute that calls it has more to do. */
export async function endCutOffSends({ now }: { readonly now: number }): Promise<number> {
  let ended = 0;
  try {
    for (const send of await leftSends(now)) if (await endSend(send)) ended += 1;
  } catch (error) {
    reportServerTrouble('minute.failed', '[publishing] the sends nobody heard the end of could not be ended', 'error', { lane: 'publishing', op: 'cut-off' }, { cause: error });
  }
  return ended;
}
