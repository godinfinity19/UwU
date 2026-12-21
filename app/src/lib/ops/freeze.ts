import 'server-only';

import { z } from 'zod';

import { isFailure, readFailed, type Failure } from '@/lib/action-result';
import { isStartFenceOn } from '@/lib/env';
import { inLanes, LANE_WIDTH } from '@/lib/net/lanes';
import { reportServerTrouble } from '@/lib/observability/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { IDEMPOTENT } from '@/lib/supabase/fetch';
import type { OpsAllocationRow } from '@/types/db';

/**
 * ── The intake frozen (ADR-198, ADR-199): the product's first part of a server's handover ──
 *
 * Once a server's owner asks for it, the journal answers `held` to every door that would start work there
 * (`start-fence.ts`), so the product's part is to say when the starts allowed before that have all ended. The minute
 * says it for each server at `handover_requested` (`ops_report`, migration 0044): the journal writes it down once no
 * start is on its way, and Rust Ops moves the server on from there.
 *
 * The same report is said again each minute until the server moves, and is one report: the journal keeps one for a
 * server's revision. With the fence off no door has stopped, so nothing is said: a handover then waits, and no server
 * is drained under work that can still begin.
 */

/**
 * The servers one minute speaks for. None behind them waits long: a server spoken for is moved by Rust Ops within a
 * minute or two, and a start on its way ends in fifteen at the most.
 */
const SERVERS_PER_MINUTE = 100;

const verdict = z.enum(['written', 'starting', 'stale', 'unadopted']);

/** How many servers the journal now holds as frozen, and how many still have a start on its way. */
export type Freeze = { readonly frozen: number; readonly starting: number };
type Asked = Pick<OpsAllocationRow, 'server_id' | 'org_id' | 'revision'>;

/** One minute's freeze, or the failure of a minute that could not read the servers. */
export async function freezeIntakes(): Promise<Freeze | Failure> {
  if (!isStartFenceOn()) return { frozen: 0, starting: 0 };
  const servers = await askedToHandOver();
  if (isFailure(servers)) return servers;
  const said = await inLanes(servers, LANE_WIDTH, reportFrozen);
  return { frozen: said.filter((word) => word === 'written').length, starting: said.filter((word) => word === 'starting').length };
}

async function askedToHandOver(): Promise<readonly Asked[] | Failure> {
  const admin = createSupabaseAdminClient();
  // nosemgrep: no-admin-client-query-without-org-filter — the minute serves every organisation; each server is then reported within its own
  const { data, error } = await admin
    .from('ops_allocations')
    .select('server_id, org_id, revision')
    .eq('stage', 'handover_requested')
    .order('server_id')
    .limit(SERVERS_PER_MINUTE);
  return error ? readFailed('ops', 'ops_allocations', error) : data;
}

/** The journal's word for one server, null when it gave none it knows. A server that moved since the read is `stale`, and read again the next minute. */
async function reportFrozen({ server_id, org_id, revision }: Asked): Promise<z.infer<typeof verdict> | null> {
  const { data, error } = await createSupabaseAdminClient()
    .rpc('ops_report', { p_server: server_id, p_org: org_id, p_seen: revision, p_fact: 'intake_frozen', p_unknown: null, p_export: null })
    .setHeader(IDEMPOTENT.header, IDEMPOTENT.value);
  const said = verdict.safeParse(data);
  if (error || !said.success || said.data === 'unadopted') {
    const line = `the intake of server ${server_id} could not be reported frozen at revision ${revision}: ${error?.message ?? (said.success ? said.data : "the journal's answer is not one it knows")}`;
    console.error(`[ops] ${line}`);
    reportServerTrouble('ops.handover', line, 'error', { step: 'freeze' });
    return null;
  }
  return said.data;
}
