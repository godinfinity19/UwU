import 'server-only';

import { isFailure } from '@/lib/action-result';
import { engineLine } from '@/lib/engines/log-line';
import { getEncryptionKey } from '@/lib/env';
import { ENGINE_LIMITER, sharedLimiter } from '@/lib/guardrails/edge-limiter';
import { withinLimits, type RateLimitPolicy } from '@/lib/guardrails/rate-limit';
import { partOf, type BytePart } from '@/lib/net/byte-range';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { askForClip } from '@/lib/templates/content-repost/engine';
import { oneLine } from '@/lib/text';
import type { PublicationStatus } from '@/types/db';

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
 * clip's length, or the part a `Range` asks for (Meta's fetcher asks `bytes=0-0` first, to learn the size), and the
 * clip is read from the engine's clip door as the platform reads the body, never held whole: a fetcher waits for
 * headers far less patiently than for bytes, and the engine takes seconds to start. What a fetch did goes to the
 * server's log.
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

/**
 * The clip's bytes from the engine's clip door, opened with no person present; null when they cannot be, and the log
 * says why. It takes no lease of the engine's server (ADR-199): the publication began under one, and refused here it
 * would fail after its platform had taken it. A server's drain waits for the publications a platform still holds.
 */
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
 * A body that opens the engine's clip door when it is first read, and relays the clip's bytes from `part.start` to
 * `part.end` as they are read: the answer's headers have already left by then. The engine's door hands out whole files
 * only, so the bytes before the part are read and passed over, and the engine is let go once the part has left. Its
 * end, or why it stopped, goes to the server's log with the bytes relayed.
 */
function engineBody(orgId: string, row: Fetchable, file: string, part: BytePart): ReadableStream<Uint8Array> {
  const named = `clip ${row.clip_number} of publication ${row.id}`;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  // the clip's bytes read from the engine so far, and how many of them were relayed
  let read = 0;
  let relayed = 0;
  const ended = (controller: ReadableStreamDefaultController<Uint8Array>): void => {
    console.warn(`[publishing] ${named} was fetched: ${relayed} bytes from byte ${part.start}`);
    controller.close();
  };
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
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return ended(controller);
          const from = read;
          read += value.byteLength;
          if (read <= part.start) continue;
          const slice = value.subarray(Math.max(0, part.start - from), Math.min(value.byteLength, part.end + 1 - from));
          relayed += slice.byteLength;
          controller.enqueue(slice);
          if (read > part.end) {
            await reader.cancel().catch(() => undefined);
            ended(controller);
          }
          return;
        }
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

/** What a fetch asked for beside the clip: who asked, as its own header says, and the part of the clip (`Range`). */
export type FetchAsk = { readonly userAgent: string | null; readonly range: string | null };

/**
 * The answer to a fetch of `file` with `ticket`: the clip, at the length its ticket names, to a GET, or the part its
 * `Range` asks for with 206 and where it lies (Meta asks `bytes=0-0` first, to learn the size); the same headers and no
 * body to a HEAD, without the engine opened. 404 for anything the ticket does not open, 416 for a part past the clip's
 * end, 429 past ten fetches of one publication's clip in ten minutes, 503 when the publication could not be read.
 */
export async function answerClipFetch(method: 'GET' | 'HEAD', file: string, ticket: string | null, ask: FetchAsk, now: number = Date.now()): Promise<Response> {
  const claims = ticket ? await verifyClipTicket(new Uint8Array(getEncryptionKey()), ticket, now) : null;
  if (!claims) return answer(404);
  if (!(await withinLimits(`clip-fetch:${claims.publicationId}`, FETCHES, sharedLimiter(ENGINE_LIMITER)))) return answer(429);
  const row = await fetchable(claims);
  if (row === 'unread') return answer(503);
  if (!row || file !== `clip-${row.clip_number}.mp4`) return answer(404);

  const asked = partOf(ask.range, claims.bytes);
  console.warn(`[publishing] clip ${row.clip_number} of publication ${row.id} is fetched (${method}${ask.range ? ` ${oneLine(ask.range).slice(0, 40)}` : ''}) by ${agentOf(ask.userAgent)}`);
  const headers = new Headers({ 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': NO_STORE, 'X-Content-Type-Options': 'nosniff' });
  if (asked === null) {
    headers.set('Content-Range', `bytes */${claims.bytes}`);
    return new Response(null, { status: 416, headers });
  }
  const part = asked === 'whole' ? { start: 0, end: claims.bytes - 1 } : asked;
  const length = part.end - part.start + 1;
  headers.set('Content-Length', String(length));
  if (asked !== 'whole') headers.set('Content-Range', `bytes ${part.start}-${part.end}/${claims.bytes}`);
  const status = asked === 'whole' ? 200 : 206;
  if (method === 'HEAD') return new Response(null, { status, headers });
  return new Response(sized({ body: engineBody(claims.orgId, row, file, part), length }), { status, headers });
}
