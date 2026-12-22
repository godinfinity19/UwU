import 'server-only';

import { isFailure, readFailed, type Failure } from '@/lib/action-result';
import { askEngine } from '@/lib/engines/unattended';
import { isStartFenceOn } from '@/lib/env';
import { inLanes, LANE_WIDTH } from '@/lib/net/lanes';
import { reportServerTrouble } from '@/lib/observability/server';
import { engineLine } from '@/lib/publishing/channels/shared';
import { CLIP_TICKET_TTL_SECONDS } from '@/lib/publishing/clip-ticket';
import { unendedRowsOfConnection } from '@/lib/publishing/publications';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { IDEMPOTENT } from '@/lib/supabase/fetch';
import type { OpsAllocationRow, OpsStartRow } from '@/types/db';

import { report } from './report';

/**
 * ── The drain (ADR-200): the product's second part of a server's handover ──
 *
 * With a server's intake frozen (`freeze.ts`) nothing new starts on it, so what is under way there can only end. The
 * minute waits for it: the leases still open, a clip a platform may still be reading off the server, and whatever the
 * engine itself says it has not finished. Then it settles the starts whose end the quiet engine tells, and reports the
 * rest as unknown. Rust Ops moves the server on from that count, to the seal at none and to a person at any.
 *
 * What only waits in the product (a clip scheduled for later, an automation's next video) is left as it is: nothing
 * of it can start on this server, and until the server is its owner's the handover may still be called off.
 */

/**
 * How long a server is waited for before a person looks, whether its engine is busy or does not answer: twelve times
 * the longest one call to the media service may take (30 minutes), and far past any run measured.
 */
export const DRAIN_LIMIT_MS = 6 * 60 * 60_000;
/** The longest a platform may still open a clip's address: every address was made before the drain began. */
const CLIP_READ_MS = CLIP_TICKET_TTL_SECONDS * 1000;

/** The servers read, newest first: one already reported stays here until its export is done, and must not crowd out a new one. */
const SERVERS_READ = 100;
const SERVERS_PER_MINUTE = 20;
/** More starts than a server ever leaves unsettled; a longer list would count short, and the journal refuses that. */
const STARTS_READ = 500;

/** How many servers were reported drained, how many still have work under way, and how many could not be looked at. */
export type Drain = { readonly drained: number; readonly working: number; readonly failed: number };

type Draining = Pick<OpsAllocationRow, 'server_id' | 'org_id' | 'revision' | 'moved_at'>;
type Start = Pick<OpsStartRow, 'id' | 'kind' | 'expires_at'>;
/** `moved`: the server left this revision while it was looked at, and its report is nobody's any more. */
type Outcome = keyof Drain | 'moved';

/** One minute's drain, or the failure of a minute that could not read the servers. */
export async function drainServers(nowMs: number): Promise<Drain | Failure> {
  if (!isStartFenceOn()) return { drained: 0, working: 0, failed: 0 };
  const servers = await notYetReported();
  if (isFailure(servers)) return servers;
  // one server's trouble is its own: the others are drained all the same
  const outcomes = await inLanes(servers, LANE_WIDTH, (server) => drain(server, nowMs).catch((error: unknown) => failed(server, error)));
  const count = (outcome: Outcome): number => outcomes.filter((each) => each === outcome).length;
  return { drained: count('drained'), working: count('working'), failed: count('failed') };
}

/** The servers being drained that no report speaks for at their revision, the ones waiting longest first. */
async function notYetReported(): Promise<readonly Draining[] | Failure> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — the minute serves every organisation; each server is then drained within its own
  const { data: draining, error } = await admin
    .from('ops_allocations')
    .select('server_id, org_id, revision, moved_at')
    .eq('stage', 'draining')
    .order('moved_at', { ascending: false })
    .limit(SERVERS_READ);
  if (error) return readFailed('ops', 'ops_allocations', error);
  if (draining.length === 0) return [];
  // nosemgrep: no-admin-client-query-without-org-filter — the reports of the servers just read, by their ids
  const { data: reports, error: unread } = await admin
    .from('ops_reports')
    .select('server_id, revision')
    .eq('fact', 'drained')
    .in('server_id', draining.map((server) => server.server_id));
  if (unread) return readFailed('ops', 'ops_reports', unread);
  const reported = new Set(reports.map((row) => `${row.server_id} ${row.revision}`));
  return draining
    .filter((server) => !reported.has(`${server.server_id} ${server.revision}`))
    .reverse()
    .slice(0, SERVERS_PER_MINUTE);
}

async function drain(server: Draining, nowMs: number): Promise<Outcome> {
  const starts = await startsLeftOn(server);
  // a start may reach the server for as long as its lease lasts, so a quiet engine says nothing before that
  if (starts.some((start) => Date.parse(start.expires_at) > nowMs)) return 'working';

  const drainingFor = nowMs - Date.parse(server.moved_at);
  const connectionId = await connectionOf(server);
  if (drainingFor < CLIP_READ_MS && connectionId && (await isClipBeingRead(server.org_id, connectionId))) return 'working';

  const quiet = await isQuiet(server, connectionId);
  if (!quiet && drainingFor < DRAIN_LIMIT_MS) return 'working';

  // what a run or a change did, it did on this server alone, and the engine has said that it is over
  const over = quiet ? starts.filter((start) => start.kind !== 'publication') : [];
  for (const start of over) await settle(server, start);
  return conclude(server, starts.length - over.length + (quiet ? 0 : 1));
}

/** Say the count to the journal, and to a person when there is one: that server waits for them. */
async function conclude(server: Draining, unknown: number): Promise<Outcome> {
  const heard = await report(server, { fact: 'drained', unknown, export: 'missing' });
  if (heard === null) return 'failed';
  if (heard !== 'written') return 'moved';
  if (unknown > 0) {
    const line = `server ${server.server_id} is drained with ${unknown} effects nobody knows, and waits for a person at revision ${server.revision}`;
    console.warn(`[ops] ${line}`);
    reportServerTrouble('ops.handover', line, 'warning', { step: 'review' });
  }
  return 'drained';
}

async function startsLeftOn({ server_id, org_id }: Draining): Promise<readonly Start[]> {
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

async function connectionOf({ server_id, org_id }: Draining): Promise<string | null> {
  const { data, error } = await createSupabaseAdminClient()
    .from('managed_servers')
    .select('connection_id')
    .eq('org_id', org_id)
    .eq('id', server_id)
    .maybeSingle();
  if (error) throw error;
  return data?.connection_id ?? null;
}

/** Whether a platform took a clip by its address and has not said it is done: it may still be reading it off the server. */
async function isClipBeingRead(orgId: string, connectionId: string): Promise<boolean> {
  const unended = await unendedRowsOfConnection(orgId, connectionId);
  if (isFailure(unended)) throw new Error('the publications of its engine could not be read');
  return unended.some((row) => row.status === 'processing');
}

/** Whether the server's engine says that nothing is under way there. One that cannot be asked, or does not answer, has not said so. */
async function isQuiet({ server_id, org_id }: Draining, connectionId: string | null): Promise<boolean> {
  const unheard = (why: string): boolean => {
    console.warn(`[ops] server ${server_id} cannot be known to be quiet: ${why}`);
    return false;
  };
  if (!connectionId) return unheard('no engine is connected');
  const { data: stored, error } = await createSupabaseAdminClient()
    .from('engine_connections')
    .select('engine, base_url, api_key_ciphertext')
    .eq('org_id', org_id)
    .eq('id', connectionId)
    .maybeSingle();
  if (error) throw error;
  if (!stored) return unheard('its engine is not connected any more');
  const answer = await askEngine(stored, (engine, creds) => engine.isIdle(creds));
  if (!answer) return unheard(`${stored.engine} has no adapter`);
  return answer.ok ? answer.value : unheard(engineLine(answer.error));
}

/** Let go of a start whose end is known. Asked twice it is let go once, so an answer the network lost is asked for again. */
async function settle({ org_id }: Draining, start: Start): Promise<void> {
  const { error } = await createSupabaseAdminClient()
    .rpc('ops_start_close', { p_ticket: start.id, p_org: org_id, p_outcome: 'settled' })
    .setHeader(IDEMPOTENT.header, IDEMPOTENT.value);
  if (error) throw error;
}

function failed({ server_id }: Draining, error: unknown): Outcome {
  const why = error instanceof Object && 'message' in error ? String(error.message) : String(error);
  const line = `server ${server_id} could not be drained this minute: ${why}`;
  console.error(`[ops] ${line}`);
  reportServerTrouble('ops.handover', line, 'error', { step: 'drain' });
  return 'failed';
}
