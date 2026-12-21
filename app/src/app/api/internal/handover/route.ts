import { NextResponse } from 'next/server';
import { z } from 'zod';

import { isFailure } from '@/lib/action-result';
import { getEncryptionKey } from '@/lib/env';
import { internalBody, isInternalCall } from '@/lib/live/internal';
import { freezeIntakes } from '@/lib/ops/freeze';

/**
 * The product's part of a server's handover (ADR-199), called by the Worker's own cron in process
 * (`lib/live/handover-dispatch.ts`): `plan` reports the intake of each server being handed over as frozen. The
 * Worker's entry answers this path with a 404 from outside; the token is the second lock. Nothing here reads a
 * person's session: no person is present.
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

  try {
    const freeze = await freezeIntakes();
    return isFailure(freeze) ? unavailable() : NextResponse.json(freeze);
  } catch (error) {
    console.error("[ops] the minute's part of the handovers failed", error);
    return unavailable();
  }
}
