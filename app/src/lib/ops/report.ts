import 'server-only';

import { z } from 'zod';

import { reportServerTrouble } from '@/lib/observability/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { IDEMPOTENT } from '@/lib/supabase/fetch';
import type { OpsAllocationRow } from '@/types/db';

/**
 * What the product says of its own part of a server's handover (ADR-198, ADR-199), told to the journal through its one
 * door (`ops_report`, migration 0044). Rust Ops moves the server on from what stands there, and from nothing else.
 */

/** A server as a minute read it: what is said of it is said of this revision, and of no other. */
export type ServerAt = Pick<OpsAllocationRow, 'server_id' | 'org_id' | 'revision'>;

/**
 * New work stopped, or the work under way ended with this many effects nobody knows. The export is `missing` until it
 * is built: what it holds waits for the pricing (the owner, 2026-12-21).
 */
export type Said = { readonly fact: 'intake_frozen' } | { readonly fact: 'drained'; readonly unknown: number; readonly export: 'missing' };

const verdict = z.enum(['written', 'starting', 'stale', 'unadopted']);
/** The journal's word: `starting` for a freeze with a start on its way, `stale` for a server that moved since it was read. */
export type Heard = Exclude<z.infer<typeof verdict>, 'unadopted'>;

/**
 * Say one fact of one server, and hear the journal's word; null when it gave none it knows, which is told with the
 * server's name. Said twice at one revision it is one report, so an answer the network lost is asked for again.
 */
export async function report({ server_id, org_id, revision }: ServerAt, said: Said): Promise<Heard | null> {
  const ended = said.fact === 'drained' ? { p_unknown: said.unknown, p_export: said.export } : { p_unknown: null, p_export: null };
  const { data, error } = await createSupabaseAdminClient()
    .rpc('ops_report', { p_server: server_id, p_org: org_id, p_seen: revision, p_fact: said.fact, ...ended })
    .setHeader(IDEMPOTENT.header, IDEMPOTENT.value);
  const heard = verdict.safeParse(data);
  if (!error && heard.success && heard.data !== 'unadopted') return heard.data;
  const why = error?.message ?? (heard.success ? heard.data : "the journal's answer is not one it knows");
  const line = `server ${server_id} could not be reported ${said.fact} at revision ${revision}: ${why}`;
  console.error(`[ops] ${line}`);
  reportServerTrouble('ops.handover', line, 'error', { step: said.fact });
  return null;
}
