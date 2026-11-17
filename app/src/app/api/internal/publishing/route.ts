import { NextResponse } from 'next/server';
import { z } from 'zod';

import { isFailure } from '@/lib/action-result';
import { getEncryptionKey, metaSettings } from '@/lib/env';
import { isInternalCall } from '@/lib/live/internal';
import { startScheduled } from '@/lib/publishing/publisher';
import { planPublishing } from '@/lib/publishing/scheduler';

/**
 * The scheduler's minute (ADR-117), called by the Worker's own cron and queue handlers in process
 * (`lib/live/publishing-dispatch.ts`): `plan` moves what platforms hold and names the publications whose time has
 * come, `start` sends one of them. The Worker's entry answers this path with a 404 from outside; the token is the
 * second lock. Nothing here reads a person's session: no person is present.
 */
export const dynamic = 'force-dynamic';

const bodySchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('plan') }),
  // any id Postgres accepts: the seeded organisation's ids carry no RFC version (BUG-18)
  z.strictObject({ op: z.literal('start'), id: z.guid() }),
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

  const settings = metaSettings();
  if (!settings.ok) {
    // nothing can be asked or sent without the app: the minute fails loudly until the Worker's secrets are set
    console.error(`[publishing] the Meta app is not set up on this Worker (missing ${settings.missing.join(', ')}); scheduled publications wait`);
    return unavailable();
  }

  try {
    if (parsed.data.op === 'plan') {
      const plan = await planPublishing({ appSecret: settings.appSecret, now: Date.now() });
      return isFailure(plan) ? unavailable() : NextResponse.json(plan);
    }
    const outcome = await startScheduled(parsed.data.id, settings.appSecret, Date.now());
    // null: another delivery took it, which is as done as this one can make it
    if (outcome !== null && isFailure(outcome)) return unavailable();
    return NextResponse.json({ status: outcome === null ? null : outcome.status });
  } catch (error) {
    console.error(`[publishing] the scheduler's ${parsed.data.op} failed`, error);
    return unavailable();
  }
}
