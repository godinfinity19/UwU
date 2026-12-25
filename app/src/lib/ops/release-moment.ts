import 'server-only';

import { z } from 'zod';

import type { StoredEngine } from '@/lib/engines/unattended';
import { reportServerTrouble } from '@/lib/observability/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { IDEMPOTENT } from '@/lib/supabase/fetch';
import type { OpsReleaseRow } from '@/types/db';

import { askWhetherIdle, connectionOf, engineOf, isOnItsWay, startsLeftOn, type EngineWord, type ServerOf } from './work';

/**
 * ── When a release may be begun on a managed server (ADR-227) ───────────────
 *
 * A release that changes what a component runs stops it, with whatever run of the customer's it is in the middle of. The
 * host does not know of that work and the product does, so the product says when: a release is offered at a moment when
 * nothing of the customer's is known to be under way, waits for one six hours at most, and is then put off, which the
 * journal keeps (`customer_busy`, 0054). No clock runs it over the work: that is its operator's word, given as it was
 * issued (`over_work`).
 *
 * Only a word that says so holds a release. A server with no engine connected, or an engine that does not answer, may be
 * the very thing it cures. What the database does not say is no word either way: nothing is begun on it.
 */

/** How long a release waits for its customer's work, from when it was issued: a drain waits as long (`DRAIN_LIMIT_MS`). */
export const HELD_FOR_MS = 6 * 60 * 60_000;

/** A release its host asks for: the server its manifest names, and its number there. */
export type Waiting = { readonly server: string; readonly release: number };
/** What becomes of it now: its host may begin it, or asks again; or it has ended, put off a moment ago or in another word. */
export type Moment = 'now' | 'later' | 'ended';

type Kept = Pick<OpsReleaseRow, 'org_id' | 'over_work'> & { readonly keptMs: number };
const putOffSchema = z.enum(['written', 'settled', 'unknown']);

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
  const { org_id, over_work, keptMs } = await keptAs(waiting);
  if (over_work) return 'now';
  if (!(await isAtWork({ server_id: waiting.server, org_id }, nowMs))) return 'now';
  if (nowMs - keptMs < HELD_FOR_MS) return 'later';
  return putOff(waiting);
}

async function keptAs({ server, release }: Waiting): Promise<Kept> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — the row says whose server it is; every read after it is within that organisation
  const { data, error } = await admin.from('ops_releases').select('org_id, over_work, kept_at').eq('server_id', server).eq('sequence', release).maybeSingle();
  if (error) throw error;
  if (!data?.kept_at) throw new Error('the journal keeps no such release');
  return { org_id: data.org_id, over_work: data.over_work, keptMs: Date.parse(data.kept_at) };
}

/** Whether work of the customer's is known to be under way: a start that may still arrive, or the engine's own word. */
async function isAtWork(server: ServerOf, nowMs: number): Promise<boolean> {
  const starts = await startsLeftOn(server);
  if (starts.some((start) => isOnItsWay(start, nowMs))) return true;
  const engine = await engineOf(server, await connectionOf(server));
  return (await heardFrom(server, engine)) === 'busy';
}

/** The engine's word; one that cannot even be asked, as with a key that does not open, has said nothing. */
function heardFrom(server: ServerOf, engine: StoredEngine | null): Promise<EngineWord> {
  return askWhetherIdle(server, engine).catch((error: unknown): EngineWord => {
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
    const line = `[ops.agent] release ${release} of ${server} is put off: its customer's work was still under way ${HELD_FOR_MS / 3_600_000} hours after it was issued`;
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
