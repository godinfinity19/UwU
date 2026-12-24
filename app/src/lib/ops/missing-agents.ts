import 'server-only';

import { z } from 'zod';

import { fail, readFailed, type Failure } from '@/lib/action-result';
import { isAgentDoorOpen } from '@/lib/env';
import { reportServerTrouble } from '@/lib/observability/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

/**
 * ── The servers whose agent never came in (ADR-206) ─────────────────────────
 *
 * A server is ordered with a token its agent brings at the first boot, good for a day (`first-boot.ts`). Once the day
 * is over with nobody let in, nothing on that host can be let in any more, so a person is told, once for each server:
 * the database ends the token in the statement that names it (`ops_agents_unclaimed`, migration 0047), so the tracker
 * is told every time and never waits out another server's ten minutes. A server whose order never went through, or that
 * was cancelled since, is not named; one on its way to its customer is named only if it comes back.
 */

/** More than the database names in one minute; the rest are named in the next. */
const SERVERS_MAX = 100;
const unclaimedSchema = z.array(z.object({ server_id: z.uuid() })).max(SERVERS_MAX);

/** How many servers were named this minute. */
export type MissingAgents = { readonly missing: number };

/** One minute's look, or the failure of a minute that could not read what the database said. */
export async function tellMissingAgents(): Promise<MissingAgents | Failure> {
  if (!isAgentDoorOpen()) return { missing: 0 };
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.rpc('ops_agents_unclaimed');
  if (error) return readFailed('ops', 'ops_agents', error);
  const servers = unclaimedSchema.safeParse(data);
  if (!servers.success) {
    reportServerTrouble('ops.agent', '[ops.agent] the servers no agent came in from: the database answered what the minute cannot read', 'error', { why: 'unread' });
    return fail('err.unexpected');
  }
  if (servers.data.length > 0) {
    const ids = servers.data.map((server) => server.server_id).join(', ');
    reportServerTrouble('ops.agent', `[ops.agent] no agent came in within the day it had, from ${ids}`, 'error', { why: 'missing' }, { everyTime: true });
  }
  return { missing: servers.data.length };
}
