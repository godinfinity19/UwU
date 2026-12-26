import { NextResponse } from 'next/server';
import { z } from 'zod';

import { isFailure } from '@/lib/action-result';
import { keepFactsFresh } from '@/lib/automation/kept-facts';
import { getEncryptionKey } from '@/lib/env';
import { internalBody, isInternalCall } from '@/lib/live/internal';
import { reportServerTrouble } from '@/lib/observability/server';
import { sweepKeptCovers } from '@/lib/publishing/cover-sweep';
import { endCutOffSends } from '@/lib/publishing/cut-off';
import { forgetFallenChannels } from '@/lib/publishing/freshness';
import { refreshIdentities } from '@/lib/publishing/identity';
import { startScheduled } from '@/lib/publishing/publisher';
import { planPublishing } from '@/lib/publishing/scheduler';

/**
 * The scheduler's minute (ADR-117), called by the Worker's own cron and queue handlers in process
 * (`lib/live/publishing-dispatch.ts`): `plan` moves what platforms hold, names the publications whose time has
 * come and then ends the sends nobody heard the end of (W-90), reads again the YouTube channels whose name and
 * picture are due (W-150), once a day lets go the kept covers nobody waits for (ADR-157), and reads again or forgets
 * what YouTube told us before it is 30 days old (`lib/automation/kept-facts.ts`); `start` sends one of them.
 * The Worker's entry answers this path with a 404 from outside; the token is the second lock. Nothing here reads a
 * person's session: no person is present. No platform's app is required here: a channel whose app is not set up on
 * this Worker says so in the server's log and leaves its publications waiting, and the others move on (ADR-118).
 */
export const dynamic = 'force-dynamic';

const bodySchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('plan') }),
  // any id Postgres accepts: the seeded organisation's ids carry no RFC version (BUG-18)
  z.strictObject({ op: z.literal('start'), id: z.guid() }),
]);

const unavailable = (): Response => NextResponse.json({ error: 'unavailable' }, { status: 503 });

export async function POST(request: Request): Promise<Response> {
  // a 404, not a 401: from outside, this route does not exist
  if (!(await isInternalCall(request, new Uint8Array(getEncryptionKey())))) {
    return new Response('not found', { status: 404 });
  }
  const parsed = bodySchema.safeParse(await internalBody(request));
  if (!parsed.success) return NextResponse.json({ error: 'invalid' }, { status: 400 });

  try {
    if (parsed.data.op === 'plan') {
      const now = Date.now();
      const plan = await planPublishing({ now });
      if (isFailure(plan)) return unavailable();
      // after the plan, which none of these fails: each is worth less than a publication on time
      const cutOff = await endCutOffSends({ now });
      const identities = await refreshIdentities({ now });
      const forgotten = await forgetFallenChannels({ now });
      const swept = await sweepKeptCovers({ now });
      const facts = await keepFactsFresh({ now });
      return NextResponse.json({ ...plan, cutOff, identities, forgotten, swept, facts });
    }
    const outcome = await startScheduled(parsed.data.id, Date.now());
    // null: another delivery took it, which is as done as this one can make it
    if (outcome !== null && isFailure(outcome)) return unavailable();
    return NextResponse.json({ status: outcome === null ? null : outcome.status });
  } catch (error) {
    const { op } = parsed.data;
    reportServerTrouble('minute.failed', `[publishing] the scheduler's ${op} failed`, 'error', { lane: 'publishing', op }, { cause: error });
    return unavailable();
  }
}
