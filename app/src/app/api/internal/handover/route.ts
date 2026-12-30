import { NextResponse } from 'next/server';
import { z } from 'zod';

import { isFailure, type Failure } from '@/lib/action-result';
import { getEncryptionKey } from '@/lib/env';
import { internalBody, isInternalCall } from '@/lib/live/internal';
import { reportServerTrouble } from '@/lib/observability/server';
import { drainServers } from '@/lib/ops/drain';
import { freezeIntakes } from '@/lib/ops/freeze';
import { tellMissingAgents } from '@/lib/ops/missing-agents';
import { tellUndoneWishes } from '@/lib/ops/undone-wishes';

/**
 * What the product owes the servers Rust Ops manages, each minute (ADR-199, ADR-200, ADR-206, ADR-249), called by the
 * Worker's own cron in process (`lib/live/handover-dispatch.ts`): `plan` reports the intake of each server being handed
 * over as frozen, drains the ones frozen before, and tells a person of the agents nobody hears from (one that never came
 * in, one that stopped asking, one that never ended its release) and of the servers wanted and not ordered or ended. The Worker's entry answers this path with a 404 from
 * outside; the token is the second lock. Nothing here reads a person's session: no person is present.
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

  // each speaks for other servers than the rest, so none waits for another or stops it
  const [freeze, drain, agents, wishes] = await Promise.all([
    part('freeze', freezeIntakes()),
    part('drain', drainServers(Date.now())),
    part('agents', tellMissingAgents()),
    part('wishes', tellUndoneWishes()),
  ]);
  return freeze && drain && agents && wishes ? NextResponse.json({ freeze, drain, agents, wishes }) : unavailable();
}

/** One part's answer, or null when it could not read the journal or broke on the way. */
async function part<T extends object>(op: 'freeze' | 'drain' | 'agents' | 'wishes', doing: Promise<T | Failure>): Promise<T | null> {
  try {
    const done = await doing;
    return isFailure(done) ? null : done;
  } catch (error) {
    reportServerTrouble('minute.failed', `[ops] the minute's ${op} failed`, 'error', { lane: 'handover', op }, { cause: error });
    return null;
  }
}
