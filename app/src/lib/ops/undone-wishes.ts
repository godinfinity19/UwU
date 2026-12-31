import 'server-only';

import { z } from 'zod';

import { fail, type Failure } from '@/lib/action-result';
import { isAgentDoorOpen } from '@/lib/env';
import { tellNamed } from '@/lib/ops/named-once';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';

/**
 * ── A server that is wanted and not there (ADR-249) ─────────────────────────
 *
 * The product writes what it wants of a server and Rust Ops brings it about, through a gateway that may say no. So what
 * is wanted and not done is looked for every minute, and a person is told of it:
 *   · at once, of a wish Rust Ops waits for a person with, in its own word (`ops_desire_waits`);
 *   · after an hour, of a server no order was accepted for and of an end the provider has not taken, whatever kept it: a
 *     limit that is reached, a gateway that is down, a Rust Ops that does not run.
 * The database writes down what it names in the statement that names it (`ops_desires_undone`, migration 0061), so a wish
 * is heard of once, and again only when it waits for something else.
 */

/** An order takes minutes, its lost answers included. */
const LATE_AFTER_HOURS = 1;

const wishSchema = z
  .object({
    server_id: z.uuid(),
    desired: z.enum(['running', 'ended']),
    waits_for: z.string().regex(/^[a-z_]{1,40}$/).nullable(),
    since: z.iso.datetime({ offset: true }),
  })
  .transform((row) => `${row.server_id} to be ${row.desired} since ${row.since} (${row.waits_for ?? 'late'})`);

/** How many wishes were named this minute. */
export type UndoneWishes = { readonly undone: number };

/** One minute's look, or the failure of a minute that could not read what the database said. */
export async function tellUndoneWishes(): Promise<UndoneWishes | Failure> {
  if (!isAgentDoorOpen()) return { undone: 0 };
  const undone = await tellNamed(
    { where: 'ops.order', why: 'undone', line: 'wanted of the provider and not done:', row: wishSchema },
    createSupabaseAdminClient().rpc('ops_desires_undone', { p_hours: LATE_AFTER_HOURS }),
  );
  return undone === null ? fail('err.unexpected') : { undone };
}
