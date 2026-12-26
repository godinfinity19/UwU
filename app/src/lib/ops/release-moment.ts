import 'server-only';

import { z } from 'zod';

import type { StoredEngine } from '@/lib/engines/unattended';
import { reportServerTrouble } from '@/lib/observability/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { IDEMPOTENT } from '@/lib/supabase/fetch';
import type { OpsReleaseRow } from '@/types/db';

import { askWhetherIdle, connectionOf, engineOf, isOnItsWay, isOwnRunOpen, lastHeardMs, startsLeftOn, type EngineWord, type ServerOf } from './work';

/**
 * ── When a release may be begun on a managed server (ADR-227) ───────────────
 *
 * A release that changes what a component runs stops it, with whatever run of the customer's it is in the middle of. The
 * host does not know of that work and the product does, so the product says when: a release is offered at a moment when
 * nothing of the customer's is known to be under way, waits for one six hours at most, and is then put off, which the
 * journal keeps (`customer_busy`, 0054). No clock runs it over the work: that is its operator's word, given as it was
 * issued (`over_work`).
 *
 * What is known is the product's own word first, a start on its way or a run of its own that has not ended, and then the
 * engine's. One that answers that it will not say is up, and counts as at work. One that does not answer has not said
 * that nothing runs: one answer is soon missed, and the next one names the run that was under way all along. While the
 * minute's own check still hears it, it is up, and its runs may be. Otherwise its silence holds a release until it has
 * lasted (`SILENT_FOR_MS`, kept in `unheard_since`), and the release may then be the very thing it cures. A host the
 * last release left stuck may have an engine that is down for good, or the one it had, at work as before: there a short
 * silence is enough (`SILENT_AFTER_STUCK_MS`), and one answer missed is not. Where none has ended on the disk the server
 * has now, there is no engine of ours to wait for. A server with no engine connected has nobody to ask. What the
 * database does not say is no word either way: nothing is begun on it.
 */

/** How long a release waits for its customer's work, from when it was issued: a drain waits as long (`DRAIN_LIMIT_MS`). */
export const HELD_FOR_MS = 6 * 60 * 60_000;
/** How long an engine has said nothing before its silence is taken for none: an engine that starts again answers sooner. */
export const SILENT_FOR_MS = 30 * 60_000;
/** The same on a host the last release left stuck: a tunnel that blinks is back sooner, and a cure is not kept waiting long. */
export const SILENT_AFTER_STUCK_MS = 5 * 60_000;

/** A release its host asks for: the server its manifest names, and its number there. */
export type Waiting = { readonly server: string; readonly release: number };
/** What becomes of it now: its host may begin it, or asks again; or it has ended, put off a moment ago or in another word. */
export type Moment = 'now' | 'later' | 'ended';

type Kept = Pick<OpsReleaseRow, 'org_id' | 'over_work'> & { readonly keptMs: number; readonly unheardMs: number | null };
const putOffSchema = z.enum(['written', 'settled', 'unknown']);
/** How a release ends that its host began. One refused or put off ran nothing there, and says nothing of its engine. */
const BEGUN = ['healthy', 'rolled_back', 'stuck'] as const;

/** Whether the moment for a release has come, or null when it could not be read, which is written down. */
export async function momentOf(waiting: Waiting, nowMs: number): Promise<Moment | null> {
  try {
    return await decide(waiting, nowMs);
  } catch (error) {
    tellUnread(waiting, error);
    return null;
  }
}

async function decide(waiting: Waiting, nowMs: number): Promise<Moment> {
  const kept = await keptAs(waiting);
  if (kept.over_work) return 'now';
  const server = { server_id: waiting.server, org_id: kept.org_id };
  const connectionId = await connectionOf(server);
  const word = await wordOn(server, connectionId, nowMs);
  if (word === 'unheard') return onSilence(waiting, kept, await silenceThatCounts(server), nowMs);
  if (kept.unheardMs !== null) await noteSilence(waiting, false);
  if (word === 'idle') return 'now';
  return nowMs - kept.keptMs < HELD_FOR_MS ? 'later' : putOff(waiting);
}

async function keptAs({ server, release }: Waiting): Promise<Kept> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — the row says whose server it is; every read after it is within that organisation
  const { data, error } = await admin
    .from('ops_releases')
    .select('org_id, over_work, kept_at, unheard_since')
    .eq('server_id', server)
    .eq('sequence', release)
    .maybeSingle();
  if (error) throw error;
  if (!data?.kept_at) throw new Error('the journal keeps no such release');
  const { org_id, over_work, kept_at, unheard_since } = data;
  return { org_id, over_work, keptMs: Date.parse(kept_at), unheardMs: unheard_since ? Date.parse(unheard_since) : null };
}

/**
 * What is known of the customer's work: a start that may still arrive, a run of the product's own, or the engine's word.
 * One that does not say, and that the minute's own check has heard lately, is up and may be at work.
 */
async function wordOn(server: ServerOf, connectionId: string | null, nowMs: number): Promise<EngineWord> {
  const starts = await startsLeftOn(server);
  if (starts.some((start) => isOnItsWay(start, nowMs))) return 'busy';
  if (await isOwnRunOpen(server, connectionId, nowMs)) return 'busy';
  const engine = await engineOf(server, connectionId);
  if (!engine) return 'idle';
  const word = await heardFrom(server, engine);
  if (word !== 'unheard') return word;
  const heardMs = await lastHeardMs(server, connectionId);
  return heardMs !== null && nowMs - heardMs < SILENT_FOR_MS ? 'busy' : 'unheard';
}

/** How long a silence has to last before it is taken for none, or null where there is no engine of ours to be silent yet. */
async function silenceThatCounts(server: ServerOf): Promise<number | null> {
  const ended = await lastEndOn(server);
  if (ended === null) return null;
  return ended === 'stuck' ? SILENT_AFTER_STUCK_MS : SILENT_FOR_MS;
}

/** How the last release its host began ended, of those since its disk was emptied by a reinstall a provider took (0054). */
async function lastEndOn({ server_id, org_id }: ServerOf): Promise<OpsReleaseRow['ended']> {
  const admin = createSupabaseAdminClient();
  const [last, emptied] = await Promise.all([
    admin
      .from('ops_releases')
      .select('ended, generation')
      .eq('org_id', org_id)
      .eq('server_id', server_id)
      .in('ended', BEGUN)
      .order('sequence', { ascending: false })
      .limit(1)
      .maybeSingle(),
    admin
      .from('ops_intents')
      .select('generation')
      .eq('org_id', org_id)
      .eq('server_id', server_id)
      .eq('kind', 'reinstall')
      .eq('outcome', 'accepted')
      .order('generation', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (last.error) throw last.error;
  if (emptied.error) throw emptied.error;
  return last.data && last.data.generation >= (emptied.data?.generation ?? 0) ? last.data.ended : null;
}

/** A silence holds the release until it has lasted as long as it must: the first time is kept, and an answer lets it go. */
async function onSilence(waiting: Waiting, { unheardMs }: Kept, countsAfterMs: number | null, nowMs: number): Promise<Moment> {
  if (countsAfterMs === null) return 'now';
  if (unheardMs === null) await noteSilence(waiting, true);
  return unheardMs !== null && nowMs - unheardMs >= countsAfterMs ? 'now' : 'later';
}

async function noteSilence({ server, release }: Waiting, unheard: boolean): Promise<void> {
  const { error } = await createSupabaseAdminClient()
    .rpc('ops_release_unheard', { p_server: server, p_sequence: release, p_unheard: unheard })
    .setHeader(IDEMPOTENT.header, IDEMPOTENT.value);
  if (error) throw error;
}

/**
 * The engine's word; one that cannot even be asked, as with a key that does not open, has said nothing. A run it only
 * keeps waiting is not asked for: it goes on with that one after the restart.
 */
function heardFrom(server: ServerOf, engine: StoredEngine): Promise<EngineWord> {
  return askWhetherIdle(server, engine, { waitsAside: true }).catch((error: unknown): EngineWord => {
    console.warn(`[ops] server ${server.server_id} could not be asked about its work: ${error instanceof Error ? error.message : String(error)}`);
    return 'unheard';
  });
}

/** End a release that waited as long as it may. The first word on how it ended stands, so its host's own is never lost. */
async function putOff({ server, release }: Waiting): Promise<Moment> {
  const { data, error } = await createSupabaseAdminClient()
    .rpc('ops_release_put_off', { p_server: server, p_sequence: release })
    .setHeader(IDEMPOTENT.header, IDEMPOTENT.value);
  if (error) throw error;
  const said = putOffSchema.parse(data);
  if (said === 'unknown') return 'later';
  if (said === 'written') {
    const line = `[ops.agent] release ${release} of ${server} is put off: its customer's work was not known to be over ${HELD_FOR_MS / 3_600_000} hours after it was issued`;
    // the journal takes this word once for each release, so the tracker is told every time
    reportServerTrouble('ops.agent', line, 'error', { ask: 'newest', why: 'customer_busy' }, { everyTime: true });
  }
  return 'ended';
}

/** A refusal of the database's was told at its own door (`supabaseFetch`); anything else is told here. */
function tellUnread({ server, release }: Waiting, error: unknown): void {
  const line = `[ops.agent] newest: whether release ${release} of ${server} may be begun could not be read`;
  if (error instanceof Error && !('code' in error)) reportServerTrouble('ops.agent', line, 'error', { ask: 'newest', why: 'unread' }, { cause: error });
  else console.warn(`${line}:`, error);
}
