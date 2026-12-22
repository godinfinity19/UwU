import 'server-only';

import { z } from 'zod';

import { fail, isFailure, type Failure } from '@/lib/action-result';
import type { EngineError } from '@/lib/engines/port';
import { isStartFenceOn } from '@/lib/env';
import { reportServerTrouble } from '@/lib/observability/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { IDEMPOTENT } from '@/lib/supabase/fetch';
import type { OpsStartKind } from '@/types/db';

/**
 * ── The start fence (ADR-199): one lease around every start of work on a managed server ──
 *
 * A server may be handed to its owner, and its intake is frozen first: from that moment nothing new starts on it. So a
 * door that starts work on a server's engine (a run, a clip read off it to publish, a change to a workflow) asks the
 * journal for a lease under a ticket it makes itself, starts, and settles the lease once it is known what came of the
 * start (migration 0043). This is the one place that happens: a door hands in its start and gets its own answer back,
 * or a `Failure` when nothing was started.
 *
 * It lets a start through without a lease on an engine the company runs no server for, and on a server the journal
 * does not hold. It never lets one through when the journal cannot answer: a start nobody wrote down could land on a
 * server already handed over. With the switch off (`OPS_START_FENCE`) nothing is asked.
 */

/** What a door starts, named by where to look when its answer never came: the engine's runs, the platform, the workflow. */
export type StartKind = OpsStartKind;
export type StartOn = { readonly orgId: string; readonly connectionId: string; readonly kind: StartKind };
/** What a start came to, and whether it is known if the engine took it: its work's own row is kept, or it was refused. */
export type Ended<T> = { readonly answer: T; readonly known: boolean };

type Lease = StartOn & { readonly ticket: string; readonly serverId: string };

/** Why a start was held back by the server's handover: the one refusal of the fence that asking again may lift. */
export const HANDOVER = 'err.handover';
/** How long work with no person waiting on it waits for its server before it asks again: the handover may be called off. */
export const WAIT_HANDOVER_MS = 60 * 60_000;

const verdict = z.enum(['open', 'held', 'unadopted']);

/** Run `start` under a lease of the server behind the connection, when the company holds one. */
export async function startFenced<T>(on: StartOn, start: () => Promise<Ended<T>>): Promise<T | Failure> {
  if (!isStartFenceOn()) return (await start()).answer;
  const lease = await openLease(on);
  if (lease === null) return (await start()).answer;
  if (isFailure(lease)) return lease;

  let known = false;
  try {
    const ended = await start();
    known = ended.known;
    return ended.answer;
  } finally {
    // a start that threw told nobody what became of it
    await closeLease(lease, known ? 'settled' : 'unknown');
  }
}

/** The lease this start goes under, null when it needs none, or why nothing may start. */
async function openLease(on: StartOn): Promise<Lease | Failure | null> {
  const admin = createSupabaseAdminClient();
  const { data: servers, error } = await admin
    .from('managed_servers')
    .select('id')
    .eq('org_id', on.orgId)
    .eq('connection_id', on.connectionId)
    .neq('status', 'retired')
    .limit(2);
  if (error) return blocked(on, 'servers', `the servers of connection ${on.connectionId} could not be read: ${error.message}`);
  const [server, another] = servers;
  if (!server) return null;
  if (another) return blocked(on, 'several', `connection ${on.connectionId} is named by more than one server`);

  const lease: Lease = { ...on, ticket: crypto.randomUUID(), serverId: server.id };
  // asked twice under one ticket it is one lease, so an answer the network lost is asked for again
  const opened = await admin
    .rpc('ops_start_open', { p_ticket: lease.ticket, p_server: lease.serverId, p_org: on.orgId, p_kind: on.kind })
    .setHeader(IDEMPOTENT.header, IDEMPOTENT.value);
  const said = verdict.safeParse(opened.data);
  if (opened.error || !said.success) {
    const failure = blocked(on, 'open', `${named(lease)} got no answer: ${opened.error?.message ?? 'not one it knows'}`);
    // the journal may have written the lease all the same, and nothing starts under it
    await closeLease(lease, 'settled');
    return failure;
  }
  if (said.data === 'held') return fail(HANDOVER);
  return said.data === 'open' ? lease : null;
}

/** Let the lease go, or keep it as unknown. A close that fails never changes what the door answers. */
async function closeLease(lease: Lease, outcome: 'settled' | 'unknown'): Promise<void> {
  if (outcome === 'unknown') console.warn(`[ops] ${named(lease)} is left unknown: no answer says whether the engine took it`);
  const { error } = await createSupabaseAdminClient()
    .rpc('ops_start_close', { p_ticket: lease.ticket, p_org: lease.orgId, p_outcome: outcome })
    .setHeader(IDEMPOTENT.header, IDEMPOTENT.value);
  // an open lease ends by itself in 15 minutes and is then counted as unknown: a delay for a handover, never a start lost
  if (error) tell(lease, 'close', `${named(lease)} could not be closed as ${outcome}: ${error.message}`);
}

/** A start that may not go because it could not be written down. */
function blocked(on: StartOn, step: string, line: string): Failure {
  tell(on, step, `${line}; nothing was started`);
  return fail('err.unexpected');
}

/** The refusals that leave nothing begun: an error this list does not name is one whose start is not known. */
const NOTHING_BEGUN: ReadonlySet<EngineError['kind']> = new Set(['refused', 'unauthorized', 'forbidden', 'unsupported', 'elsewhere']);

/**
 * Whether the engine certainly took nothing of a start it answered with this error. An engine that did not answer in
 * time, broke on it (5xx) or said something nobody could read may have begun it all the same (W-63).
 */
export function tookNothing(error: EngineError): boolean {
  if (error.kind === 'rejected') return error.status < 500;
  return NOTHING_BEGUN.has(error.kind);
}

const named = (lease: Lease): string => `lease ${lease.ticket} (${lease.kind}) on server ${lease.serverId}`;

function tell(on: StartOn, step: string, line: string): void {
  console.error(`[ops] ${line}`);
  reportServerTrouble('ops.start', line, 'error', { step, kind: on.kind });
}
