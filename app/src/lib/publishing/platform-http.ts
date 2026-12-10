import 'server-only';

import type { z } from 'zod';

import { readCappedText } from '@/lib/net/capped-body';
import { resilientFetch } from '@/lib/net/resilient-fetch';
import { oneLine } from '@/lib/text';

import { platformFail, platformOk, type PlatformError, type PlatformResult } from './platform-error';

/**
 * ── One call to a platform's API, for the platforms after Meta (ADR-118) ─────
 *
 * Google's and TikTok's calls keep Meta's rules (`lib/meta/graph.ts`): a timeout and `redirect: 'manual'`, so a token
 * is never replayed to the host a 3xx names; a read is tried again after a network failure and a write never is (a
 * post sent twice is two posts); an answer is read no further than 1 MB and parsed by a schema before anything uses
 * it; and each platform's error body is read into the shared kinds by its own reader. Nothing here logs a URL, a
 * token or a body.
 */

export const PLATFORM_ANSWER_MAX_BYTES = 1024 * 1024;
const REQUEST_TIMEOUT_MS = 15_000;

export type PlatformCall = {
  readonly url: string;
  readonly method: 'GET' | 'POST' | 'DELETE';
  readonly headers?: Readonly<Record<string, string>>;
  /** sent as JSON */
  readonly json?: unknown;
  /** sent as a form, the shape an OAuth token endpoint takes */
  readonly form?: Readonly<Record<string, string>>;
};

/** How one platform's error answer reads as the shared kinds; the headers say when a limit ends (`policy.ts`). */
export type ErrorReader = (status: number, text: string, headers: Headers) => PlatformError;

function payloadOf(call: PlatformCall): { readonly body: string; readonly type: string } | null {
  if (call.form) return { body: new URLSearchParams(call.form).toString(), type: 'application/x-www-form-urlencoded' };
  if (call.json !== undefined) return { body: JSON.stringify(call.json), type: 'application/json; charset=UTF-8' };
  return null;
}

/** One request to a platform, its answer parsed with `schema` and its refusal read by `readError`. */
export async function platformCall<T>(call: PlatformCall, schema: z.ZodType<T>, readError: ErrorReader): Promise<PlatformResult<T>> {
  const payload = payloadOf(call);
  const init: RequestInit = {
    method: call.method,
    headers: { accept: 'application/json', ...(payload ? { 'content-type': payload.type } : {}), ...call.headers },
    body: payload?.body,
    redirect: 'manual',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  };
  let res: Response;
  try {
    // a read is tried again after a network failure; a write never is
    res = call.method === 'GET' ? await resilientFetch(call.url, init) : await fetch(call.url, init);
  } catch (error) {
    return platformFail({ kind: 'unreachable', detail: error instanceof Error ? oneLine(error.message) : 'fetch failed' });
  }
  return platformAnswer(res, schema, readError);
}

/** A platform's answer, read no further than 1 MB and parsed with `schema`. Exported for the uploads, which answer the same way. */
export async function platformAnswer<T>(res: Response, schema: z.ZodType<T>, readError: ErrorReader): Promise<PlatformResult<T>> {
  const read = await readCappedText(res, PLATFORM_ANSWER_MAX_BYTES);
  if (!read.ok) {
    return platformFail(
      read.reason === 'tooLarge'
        ? { kind: 'malformed', detail: 'The answer was larger than 1 MB.' }
        : { kind: 'unreachable', detail: 'The answer was cut off before it ended.' },
    );
  }
  if (!res.ok) return platformFail(readError(res.status, read.text, res.headers));
  let body: unknown = null;
  if (read.text.trim() !== '') {
    try {
      body = JSON.parse(read.text);
    } catch {
      return platformFail({ kind: 'malformed', detail: 'The answer was not JSON.' });
    }
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return platformFail({ kind: 'malformed', detail: oneLine(parsed.error.issues[0]?.message ?? 'unexpected shape') });
  return platformOk(parsed.data);
}
