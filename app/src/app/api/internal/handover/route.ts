import { NextResponse } from 'next/server';
import { z } from 'zod';

import { isFailure, type Failure } from '@/lib/action-result';
import { getEncryptionKey } from '@/lib/env';
import { internalBody, isInternalCall } from '@/lib/live/internal';
import { reportServerTrouble } from '@/lib/observability/server';
import { drainServers } from '@/lib/ops/drain';
import { freezeIntakes } from '@/lib/ops/freeze';

/**
 * The product's parts of a server's handover (ADR-199, ADR-200), called by the Worker's own cron in process
 * (`lib/live/handover-dispatch.ts`): `plan` reports the intake of each server being handed over as frozen, and drains
 * the ones frozen before. The Worker's entry answers this path with a 404 from outside; the token is the second lock.
 * Nothing here reads a person's session: no person is present.
 */
export const dynamic = 'force-dynamic';

const bodySchema = z.strictObject({ op: z.literal('plan') });

const unavailable = (): Response => NextResponse.json({ error: 'unavailable' }, { status: 503 });

export async function POST(request: Request): Promise<Response> {
  // a 404, not a 401: from outside, this route does not exist
  if (!(await isInternalCall(request, new Uint8Array(getEncryptionKey())))) {
    return new Response('not found', { status: 404 });
  }
  if (!bodySchema.safeParse(await internalBody(request)).success) return NextResponse.json({ error: 'invalid' }, { status: 400 });

  // they speak for servers at two different stages, so neither waits for the other or stops it
  const [freeze, drain] = await Promise.all([part('freeze', freezeIntakes()), part('drain', drainServers(Date.now()))]);
  return freeze && drain ? NextResponse.json({ freeze, drain }) : unavailable();
}

/** One part's answer, or null when it could not read the journal or broke on the way. */
async function part<T extends object>(op: 'freeze' | 'drain', doing: Promise<T | Failure>): Promise<T | null> {
  try {
    const done = await doing;
    return isFailure(done) ? null : done;
  } catch (error) {
    reportServerTrouble('minute.failed', `[ops] the minute's ${op} failed`, 'error', { lane: 'handover', op }, { cause: error });
    return null;
  }
}
