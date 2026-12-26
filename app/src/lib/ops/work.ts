import 'server-only';

import { engineLine } from '@/lib/engines/log-line';
import type { EngineError, IdleOptions } from '@/lib/engines/port';
import { askEngine, type StoredEngine } from '@/lib/engines/unattended';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import type { OpsAllocationRow, OpsStartRow } from '@/types/db';

/**
 * ── What is under way on a managed server, as the product knows it ──────────
 *
 * A server's host cannot tell its customer's work from its own quiet; the product can. Two of its parts ask: a handover
 * waits for that work to end (`drain.ts`), and a release waits for a moment without it (`release-moment.ts`). Both read
 * it here, and each decides for itself what an engine's silence means.
 */

/** A managed server and the organisation it is run for, which every read here stays within. */
export type ServerOf = Pick<OpsAllocationRow, 'server_id' | 'org_id'>;
/** A start of work on a server that nobody settled. */
export type Start = Pick<OpsStartRow, 'id' | 'kind' | 'expires_at'>;
/**
 * What a server's engine says of its work; `unheard` when none is connected, or it cannot be asked or does not answer. One
 * that answers that it will not say is `busy`: it is up, and so is whatever it runs.
 */
export type EngineWord = 'idle' | 'busy' | 'unheard';

/** More starts than a server ever leaves unsettled; a longer list would count short, and the journal refuses that. */
const STARTS_READ = 500;
/** How long a run of the product's own is silent and still under way: the longest a stage of its workflow may take. */
export const OWN_RUN_SILENT_MS = 6 * 60 * 60_000;
/** The engine's own refusals: it does not take the product's key any more, or not for this question. */
const WILL_NOT_SAY: ReadonlySet<EngineError['kind']> = new Set(['unauthorized', 'forbidden']);

export async function startsLeftOn({ server_id, org_id }: ServerOf): Promise<readonly Start[]> {
  const { data, error } = await createSupabaseAdminClient()
    .from('ops_starts')
    .select('id, kind, expires_at')
    .eq('org_id', org_id)
    .eq('server_id', server_id)
    .order('id')
    .limit(STARTS_READ);
  if (error) throw error;
  return data;
}

/** Whether a start may still reach its server: for as long as its lease lasts, so a quiet engine says nothing before that. */
export const isOnItsWay = (start: Start, nowMs: number): boolean => Date.parse(start.expires_at) > nowMs;

export async function connectionOf({ server_id, org_id }: ServerOf): Promise<string | null> {
  const { data, error } = await createSupabaseAdminClient()
    .from('managed_servers')
    .select('connection_id')
    .eq('org_id', org_id)
    .eq('id', server_id)
    .maybeSingle();
  if (error) throw error;
  return data?.connection_id ?? null;
}

/** The engine behind a server's connection, as it is reached, or null when the product holds none. */
export async function engineOf({ org_id }: ServerOf, connectionId: string | null): Promise<StoredEngine | null> {
  if (!connectionId) return null;
  const { data, error } = await createSupabaseAdminClient()
    .from('engine_connections')
    .select('engine, base_url, api_key_ciphertext')
    .eq('org_id', org_id)
    .eq('id', connectionId)
    .maybeSingle();
  if (error) throw error;
  return data;
}

/** When the minute's own check last had an answer of the engine, while its last one was an answer; null when it was not. */
export async function lastHeardMs({ org_id }: ServerOf, connectionId: string | null): Promise<number | null> {
  if (!connectionId) return null;
  const { data, error } = await createSupabaseAdminClient()
    .from('engine_connections')
    .select('status, last_tested_at')
    .eq('org_id', org_id)
    .eq('id', connectionId)
    .maybeSingle();
  if (error) throw error;
  return data?.status === 'connected' && data.last_tested_at ? Date.parse(data.last_tested_at) : null;
}

/**
 * Whether a run of the product's own has not ended on the server's engine: one it started there (`request`), or one that
 * reports to it (`progress`). The engine alone cannot say so: it only keeps such a run waiting, while the media service
 * beside it is at work on it. The other open runs the product keeps are the customer's own as a sync last saw them, and
 * of those the engine's word is the newer. A run nobody has heard of for longer than a stage takes was left open.
 */
export async function isOwnRunOpen({ org_id }: ServerOf, connectionId: string | null, nowMs: number): Promise<boolean> {
  if (!connectionId) return false;
  const isOpenWith = async (mark: 'request' | 'progress'): Promise<boolean> => {
    const { data, error } = await createSupabaseAdminClient()
      .from('workflow_runs')
      .select('id')
      .eq('org_id', org_id)
      .eq('connection_id', connectionId)
      .in('status', ['queued', 'running'])
      .is('finished_at', null)
      .not(mark, 'is', null)
      .gt('synced_at', new Date(nowMs - OWN_RUN_SILENT_MS).toISOString())
      .limit(1);
    if (error) throw error;
    return data.length > 0;
  };
  return (await Promise.all([isOpenWith('request'), isOpenWith('progress')])).includes(true);
}

/**
 * What a server's engine says of its own work, in its own word or none: an answer that does not say is written down, and
 * never taken for quiet. Whether a run that only waits is work, the one who asks says: it outlives a restart, and not
 * the server.
 */
export async function askWhetherIdle({ server_id }: ServerOf, engine: StoredEngine | null, opts: Required<IdleOptions>): Promise<EngineWord> {
  const notSaid = (why: string, word: EngineWord = 'unheard'): EngineWord => {
    console.warn(`[ops] server ${server_id} cannot be known to be quiet: ${why}`);
    return word;
  };
  if (!engine) return notSaid('no engine is connected');
  const answer = await askEngine(engine, (port, creds) => port.isIdle(creds, opts));
  if (!answer) return notSaid(`${engine.engine} has no adapter`);
  if (!answer.ok) return notSaid(engineLine(answer.error), WILL_NOT_SAY.has(answer.error.kind) ? 'busy' : 'unheard');
  return answer.value ? 'idle' : 'busy';
}
