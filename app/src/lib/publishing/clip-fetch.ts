import 'server-only';

import { isFailure } from '@/lib/action-result';
import { getEncryptionKey } from '@/lib/env';
import { ENGINE_LIMITER, sharedLimiter } from '@/lib/guardrails/edge-limiter';
import { withinLimits, type RateLimitPolicy } from '@/lib/guardrails/rate-limit';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { askForClip } from '@/lib/templates/content-repost/engine';
import { oneLine } from '@/lib/text';
import type { PublicationStatus } from '@/types/db';

import { engineLine } from './channels/shared';
import { sized } from './clip-bytes';
import { verifyClipTicket, type ClipTicketClaims } from './clip-ticket';
import { UNENDED } from './publications';
import { openRunDoor } from './run-door';

/**
 * ── A clip fetched by the platform it was handed to (ADR-172) ────────────────
 *
 * The answer at the address `clip-address.ts` makes: no session, since Meta's fetcher has none, so the ticket in its
 * query is the whole of the right to it. A ticket that is not ours, is spent, names another clip, or a publication
 * that has ended or is not of its organisation, is a 404 that says nothing. Otherwise the answer leaves at once with the
 * clip's length, and the clip is read from the engine's clip door as the platform reads the body, never held whole: a
 * fetcher waits for headers far less patiently than for bytes, and the engine takes seconds to start. What a fetch did
 * goes to the server's log: a measurement of a path nobody has watched live yet.
 */

const NO_STORE = 'private, no-store';
/** How many fetches of one publication's clip in ten minutes: Meta fetches a clip it was handed once or twice. */
const FETCHES: RateLimitPolicy = { limit: 10, windowMs: 10 * 60_000 };

const answer = (status: number): Response => new Response(null, { status, headers: { 'Cache-Control': NO_STORE } });

type Fetchable = { readonly id: string; readonly run_id: string; readonly clip_number: number; readonly status: PublicationStatus };

/** The publication a ticket names, in the ticket's organisation and not yet ended; null when there is none, `unread` when it could not be read. */
async function fetchable(claims: ClipTicketClaims): Promise<Fetchable | null | 'unread'> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from('publications')
    .select('id, run_id, clip_number, status')
    .eq('org_id', claims.orgId)
    .eq('id', claims.publicationId)
    .maybeSingle();
  if (error) {
    console.error('[publishing] a fetched clip’s publication could not be read:', error.code ?? '', error.message);
    return 'unread';
  }
  const row = data as Fetchable | null;
  return row && UNENDED.includes(row.status) ? row : null;
}

/** The clip's bytes from the engine's clip door, opened with no person present; null when they cannot be, and the log says why. */
async function openFromEngine(orgId: string, row: Fetchable, file: string): Promise<ReadableStream<Uint8Array> | null> {
  const opened = await openRunDoor(orgId, row.run_id);
  if (isFailure(opened)) {
    console.error(`[publishing] the run of publication ${row.id} could not be opened for a fetch: ${opened.key}`);
    return null;
  }
  const clip = await askForClip(opened.door, opened.engineRunId, file);
  if (!clip.ok) {
    console.error(`[publishing] clip ${row.clip_number} of publication ${row.id} could not be read from the engine for a fetch: ${engineLine(clip.error)}`);
    return null;
  }
  return clip.value.body;
}

/**
 * A body that opens the engine's clip door when it is first read, and relays the clip as it is read: the answer's
 * headers have already left by then. Its end, or why it stopped, goes to the server's log with the bytes relayed.
 */
function engineBody(orgId: string, row: Fetchable, file: string): ReadableStream<Uint8Array> {
  const named = `clip ${row.clip_number} of publication ${row.id}`;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  let relayed = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (!reader) {
        const body = await openFromEngine(orgId, row, file);
        if (!body) {
          controller.error(new Error('The engine did not hand the clip over.'));
          return;
        }
        reader = body.getReader();
      }
      try {
        const { done, value } = await reader.read();
        if (done) {
          console.warn(`[publishing] ${named} was fetched whole: ${relayed} bytes`);
          controller.close();
          return;
        }
        relayed += value.byteLength;
        controller.enqueue(value);
      } catch (error) {
        console.error(`[publishing] the engine’s stream of ${named} failed after ${relayed} bytes of a fetch: ${error instanceof Error ? oneLine(error.message) : 'read failed'}`);
        controller.error(error);
      }
    },
    cancel(reason) {
      console.error(`[publishing] the fetch of ${named} was let go after ${relayed} bytes`);
      return reader?.cancel(reason);
    },
  });
}

/** Who fetched, as its own header says, on one short line for the log: not a person, a platform's fetcher. */
const agentOf = (userAgent: string | null): string => (userAgent ? oneLine(userAgent).slice(0, 160) : 'an agent that named none');

/**
 * The answer to a fetch of `file` with `ticket`: the clip, at the length its ticket names, to a GET; the same headers
 * and no body to a HEAD, without the engine opened. 404 for anything the ticket does not open, 429 past ten fetches
 * of one publication's clip in ten minutes, 503 when the publication could not be read.
 */
export async function answerClipFetch(method: 'GET' | 'HEAD', file: string, ticket: string | null, userAgent: string | null, now: number = Date.now()): Promise<Response> {
  const claims = ticket ? await verifyClipTicket(new Uint8Array(getEncryptionKey()), ticket, now) : null;
  if (!claims) return answer(404);
  if (!(await withinLimits(`clip-fetch:${claims.publicationId}`, FETCHES, sharedLimiter(ENGINE_LIMITER)))) return answer(429);
  const row = await fetchable(claims);
  if (row === 'unread') return answer(503);
  if (!row || file !== `clip-${row.clip_number}.mp4`) return answer(404);

  console.warn(`[publishing] clip ${row.clip_number} of publication ${row.id} is fetched (${method}) by ${agentOf(userAgent)}`);
  const headers = new Headers({ 'Content-Type': 'video/mp4', 'Content-Length': String(claims.bytes), 'Cache-Control': NO_STORE, 'X-Content-Type-Options': 'nosniff' });
  if (method === 'HEAD') return new Response(null, { status: 200, headers });
  return new Response(sized({ body: engineBody(claims.orgId, row, file), length: claims.bytes }), { status: 200, headers });
}
