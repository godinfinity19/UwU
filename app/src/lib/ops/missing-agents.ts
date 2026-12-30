import 'server-only';

import { z } from 'zod';

import { fail, type Failure } from '@/lib/action-result';
import { isAgentDoorOpen } from '@/lib/env';
import { tellNamed, type Watch } from '@/lib/ops/named-once';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

/**
 * ── What only an agent's silence tells (ADR-206) ────────────────────────────
 *
 * An agent speaks for its server or nothing does, so what it does not say is looked for every minute, and a person is told:
 *   · of a server whose agent never came in. It is ordered with a token its agent brings at the first boot, good for a
 *     day (`runtime/provider/src/gate/create.rs`); once the day is over with nobody let in, nothing on that host can be
 *     let in any more. A server whose order never went through, or that was cancelled since, is not named; one on its
 *     way to its customer is named only if it comes back;
 *   · of a host that came in and has stopped asking: its server is down, cut off, or left without its agent;
 *   · of a release its host was given and never ended. An agent says how one ended and nothing else of it, so one that
 *     waits for a person, as one whose journal it cannot explain, looks like one still being applied.
 * The database writes down what it names in the statement that names it (`ops_agents_unclaimed`, migration 0047;
 * `ops_agents_silent` and `ops_releases_unended`, 0060). Each is heard of once, a host again only when it came back and
 * stopped again.
 */

/** How long a host has asked nothing. It asks every few minutes, but for the while a release or a restart takes it. */
export const SILENT_FOR_HOURS = 6;
/** How long ago a release was kept. A host would refuse by now one it had not begun: none is signed good for as long. */
export const UNENDED_FOR_HOURS = 24;

const moment = z.iso.datetime({ offset: true });
/** Each watch's row, read into the words that name it. */
const unclaimedSchema = z.object({ server_id: z.uuid() }).transform((row) => row.server_id);
const silentSchema = z.object({ server_id: z.uuid(), silent_since: moment }).transform((row) => `${row.server_id} since ${row.silent_since}`);
const unendedSchema = z
  .object({ server_id: z.uuid(), sequence: z.int().positive(), kept_at: moment })
  .transform((row) => `${row.sequence} of ${row.server_id} given at ${row.kept_at}`);

/** How many were named this minute: servers no agent came in from, hosts gone silent, and releases that never ended. */
export type MissingAgents = { readonly missing: number; readonly silent: number; readonly unended: number };

/** One minute's look, or the failure of a minute that could not read what the database said. */
export async function tellMissingAgents(): Promise<MissingAgents | Failure> {
  if (!isAgentDoorOpen()) return { missing: 0, silent: 0, unended: 0 };
  const admin = createSupabaseAdminClient();
  const [missing, silent, unended] = await Promise.all([
    tell({ why: 'missing', line: 'no agent came in within the day it had, from', row: unclaimedSchema }, admin.rpc('ops_agents_unclaimed')),
    tell(
      { why: 'silent', line: `${SILENT_FOR_HOURS} hours without a word from the agent of`, row: silentSchema },
      admin.rpc('ops_agents_silent', { p_hours: SILENT_FOR_HOURS }),
    ),
    tell(
      { why: 'unended', line: `${UNENDED_FOR_HOURS} hours without an end to release`, row: unendedSchema },
      admin.rpc('ops_releases_unended', { p_hours: UNENDED_FOR_HOURS }),
    ),
  ]);
  // whatever each could name has been told by now, so one that could not be read keeps nothing from a person
  if (missing === null || silent === null || unended === null) return fail('err.unexpected');
  return { missing, silent, unended };
}

/** One of the three, told under the word it is counted by. */
const tell = (watch: Omit<Watch, 'where'> & { readonly why: keyof MissingAgents }, asked: Parameters<typeof tellNamed>[1]): Promise<number | null> =>
  tellNamed({ where: 'ops.agent', ...watch }, asked);
