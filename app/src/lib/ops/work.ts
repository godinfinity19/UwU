import 'server-only';

import { engineLine } from '@/lib/engines/log-line';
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
/** What a server's engine says of its work; `unheard` when none is connected, or it cannot be asked or does not answer. */
export type EngineWord = 'idle' | 'busy' | 'unheard';

/** More starts than a server ever leaves unsettled; a longer list would count short, and the journal refuses that. */
const STARTS_READ = 500;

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

/** What a server's engine says of its own work, in its own word or none: silence is written down, and never taken for one. */
export async function askWhetherIdle({ server_id }: ServerOf, engine: StoredEngine | null): Promise<EngineWord> {
  const unheard = (why: string): EngineWord => {
    console.warn(`[ops] server ${server_id} cannot be known to be quiet: ${why}`);
    return 'unheard';
  };
  if (!engine) return unheard('no engine is connected');
  const answer = await askEngine(engine, (port, creds) => port.isIdle(creds));
  if (!answer) return unheard(`${engine.engine} has no adapter`);
  if (!answer.ok) return unheard(engineLine(answer.error));
  return answer.value ? 'idle' : 'busy';
}
