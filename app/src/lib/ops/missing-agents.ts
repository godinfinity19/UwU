import 'server-only';

import { z } from 'zod';

import { fail, readFailed, type Failure } from '@/lib/action-result';
import { isAgentDoorOpen } from '@/lib/env';
import { reportServerTrouble } from '@/lib/observability/server';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

/**
 * ── What only an agent's silence tells (ADR-206) ────────────────────────────
 *
 * An agent speaks for its server or nothing does, so what it does not say is looked for every minute, and a person is told:
 *   · of a server whose agent never came in. It is ordered with a token its agent brings at the first boot, good for a
 *     day (`first-boot.ts`); once the day is over with nobody let in, nothing on that host can be let in any more. A
 *     server whose order never went through, or that was cancelled since, is not named; one on its way to its customer
 *     is named only if it comes back;
 *   · of a host that came in and has stopped asking: its server is down, cut off, or left without its agent;
 *   · of a release its host was given and never ended. An agent says how one ended and nothing else of it, so one that
 *     waits for a person, as one whose journal it cannot explain, looks like one still being applied.
 * The database writes down what it names in the statement that names it (`ops_agents_unclaimed`, migration 0047;
 * `ops_agents_silent` and `ops_releases_unended`, 0060). Each is heard of once, a host again only when it came back and
 * stopped again, so the tracker is told every time and never waits out another server's ten minutes.
 */

/** How long a host has asked nothing. It asks every few minutes, but for the while a release or a restart takes it. */
export const SILENT_FOR_HOURS = 6;
/** How long ago a release was kept. A host would refuse by now one it had not begun: none is signed good for as long. */
export const UNENDED_FOR_HOURS = 24;

/** More than the database names in one minute; the rest are named in the next. */
const NAMED_MAX = 100;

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

type Watch = { readonly why: keyof MissingAgents; readonly line: string; readonly row: z.ZodType<string> };
type Asked = PromiseLike<{ readonly data: unknown; readonly error: { readonly code?: string; readonly message: string } | null }>;

/** All that one watch names in one line to a person: how many, or null when its answer could not be read. */
async function tell({ why, line, row }: Watch, asked: Asked): Promise<number | null> {
  const { data, error } = await asked;
  if (error) {
    readFailed('ops', `ops_agents (${why})`, error);
    return null;
  }
  const named = z.array(row).max(NAMED_MAX).safeParse(data);
  if (!named.success) {
    reportServerTrouble('ops.agent', `[ops.agent] ${why}: the database answered what the minute cannot read`, 'error', { why: 'unread' });
    return null;
  }
  if (named.data.length > 0) {
    reportServerTrouble('ops.agent', `[ops.agent] ${line} ${named.data.join(', ')}`, 'error', { why }, { everyTime: true });
  }
  return named.data.length;
}
