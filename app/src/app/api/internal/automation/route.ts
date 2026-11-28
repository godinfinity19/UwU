import { NextResponse } from 'next/server';
import { z } from 'zod';

import { isFailure } from '@/lib/action-result';
import { advanceJob } from '@/lib/automation/conductor';
import { planAutomation } from '@/lib/automation/watch';
import { getEncryptionKey } from '@/lib/env';
import { isInternalCall } from '@/lib/live/internal';

/**
 * Full automation's minute (ADR-139), called by the Worker's own cron and queue handlers in process
 * (`lib/live/automation-dispatch.ts`): `plan` looks at the sources due a look, gives new videos jobs and names the
 * due jobs; `advance` moves one job one step. The Worker's entry answers this path with a 404 from outside; the token
 * is the second lock. Nothing here reads a person's session: no person is present.
 */
export const dynamic = 'force-dynamic';

const bodySchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('plan') }),
  // any id Postgres accepts: the seeded organisation's ids carry no RFC version (BUG-18)
  z.strictObject({ op: z.literal('advance'), org: z.guid(), id: z.guid() }),
]);

async function readBody(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    // not JSON: the schema refuses it below
    return null;
  }
}

const unavailable = (): Response => NextResponse.json({ error: 'unavailable' }, { status: 503 });

export async function POST(request: Request): Promise<Response> {
  // a 404, not a 401: from outside, this route does not exist
  if (!(await isInternalCall(request, new Uint8Array(getEncryptionKey())))) {
    return new Response('not found', { status: 404 });
  }
  const parsed = bodySchema.safeParse(await readBody(request));
  if (!parsed.success) return NextResponse.json({ error: 'invalid' }, { status: 400 });

  try {
    if (parsed.data.op === 'plan') {
      const plan = await planAutomation(Date.now());
      return isFailure(plan) ? unavailable() : NextResponse.json(plan);
    }
    const step = await advanceJob(parsed.data.org, parsed.data.id, Date.now());
    // a job that could not be read is asked about again by the queue; anything else moved as far as it could
    if (step !== null && typeof step === 'object' && isFailure(step)) return unavailable();
    return NextResponse.json({ step });
  } catch (error) {
    console.error(`[automation] the minute's ${parsed.data.op} failed`, error);
    return unavailable();
  }
}
