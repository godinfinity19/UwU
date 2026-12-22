import 'server-only';

import { isFailure, readFailed, type Failure } from '@/lib/action-result';
import { isStartFenceOn } from '@/lib/env';
import { inLanes, LANE_WIDTH } from '@/lib/net/lanes';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

import { report, type ServerAt } from './report';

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

/** How many servers the journal now holds as frozen, and how many still have a start on its way. */
export type Freeze = { readonly frozen: number; readonly starting: number };

/** One minute's freeze, or the failure of a minute that could not read the servers. */
export async function freezeIntakes(): Promise<Freeze | Failure> {
  if (!isStartFenceOn()) return { frozen: 0, starting: 0 };
  const servers = await askedToHandOver();
  if (isFailure(servers)) return servers;
  const said = await inLanes(servers, LANE_WIDTH, (server) => report(server, { fact: 'intake_frozen' }));
  return { frozen: said.filter((word) => word === 'written').length, starting: said.filter((word) => word === 'starting').length };
}

async function askedToHandOver(): Promise<readonly ServerAt[] | Failure> {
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
