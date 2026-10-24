import 'server-only';

import { z } from 'zod';

import { engineFail, engineOk, type EngineResult } from '@/lib/engines/port';
import { resilientFetch } from '@/lib/net/resilient-fetch';
import { oneLine } from '@/lib/text';

/**
 * ── One HTTP round-trip to an engine ─────────────────────────────────────────
 *
 * What every adapter needs from the network, written once because each line
 * of it is a security or reliability decision that must not drift between
 * engines:
 *   · a timeout, so a hung engine cannot hold a Server Action open;
 *   · `redirect: 'manual'`, so a credential header is never replayed to the
 *     host a 3xx names — a redirect comes back as `rejected`, not followed;
 *   · every remote condition as a value (`EngineResult`), never a throw;
 *   · a body that stays `unknown` until a zod schema accepts it.
 *
 * The adapter builds the URL and the auth header; this module never learns
 * which engine it is talking to, and never logs either.
 */

const REQUEST_TIMEOUT_MS = 10_000;

/**
 * The most an engine's answer may weigh. A workflow's definition is the largest
 * thing we read — tens of kilobytes is usual — and an engine is an address a
 * customer typed, so a body past this is refused rather than held in a Worker
 * whose memory other requests share.
 */
export const MAX_BODY_BYTES = 4 * 1024 * 1024;

/** What a 403 with an empty body is reported as — the status, so the line is never blank. */
const FORBIDDEN_WITHOUT_BODY = 'HTTP 403';

export type EngineRequest = {
  readonly url: string;
  readonly method?: 'GET' | 'POST' | 'DELETE';
  readonly headers: Readonly<Record<string, string>>;
  /** serialised as JSON when present */
  readonly body?: unknown;
  /**
   * sent as `application/x-www-form-urlencoded` instead of `body` — the shape an
   * OAuth token endpoint takes (the hosting provider's, `lib/contabo/adapter.ts`)
   */
  readonly form?: Readonly<Record<string, string>>;
};

type Body = { ok: true; text: string } | { ok: false; reason: 'tooLarge' | 'cutOff' };

/**
 * The body as text, read no further than `MAX_BODY_BYTES`: refused unread when
 * it declares more, and abandoned the moment it streams past the limit — a
 * missing or false `content-length` must not be what decides.
 */
async function readBody(res: Response): Promise<Body> {
  const declared = Number(res.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    await res.body?.cancel().catch(() => undefined);
    return { ok: false, reason: 'tooLarge' };
  }
  if (!res.body) return { ok: true, text: '' };

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return { ok: true, text: text + decoder.decode() };
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, reason: 'tooLarge' };
      }
      text += decoder.decode(value, { stream: true });
    }
  } catch {
    return { ok: false, reason: 'cutOff' };
  }
}

/** An error body's most useful line, or `''` when it could not be read. */
async function errorLine(res: Response): Promise<string> {
  const body = await readBody(res);
  return body.ok ? errorDetail(body.text) : '';
}

type Parsed = { ok: true; value: unknown } | { ok: false };

function parseJson(text: string): Parsed {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

/** n8n says `{ message }`, Make says `{ message, detail }` — the more specific line wins. */
const errorBody = z.object({ detail: z.string().optional(), message: z.string().optional() });

/** The most useful line of an error body: its `detail` or `message` when it is JSON, else its first line. */
export function errorDetail(text: string): string {
  const parsed = parseJson(text);
  if (parsed.ok) {
    const shape = errorBody.safeParse(parsed.value);
    const line = shape.success ? (shape.data.detail ?? shape.data.message) : undefined;
    if (line) return oneLine(line);
  }
  return oneLine(text);
}

/** The request's body as text with its media type — a form when it has one, else JSON, else nothing. */
function encodePayload(req: EngineRequest): { text: string; type: string } | null {
  if (req.form) return { text: new URLSearchParams(req.form).toString(), type: 'application/x-www-form-urlencoded' };
  if (req.body !== undefined) return { text: JSON.stringify(req.body), type: 'application/json' };
  return null;
}

/**
 * Send one request and parse the answer with `schema`.
 * 401 → `unauthorized` (the key is not accepted); 403 → `forbidden` with the
 * engine's own line (the key is, this request is not — a missing scope or a
 * plan without API access, which a "check your key" message would misdirect);
 * any other non-2xx (3xx included) → `rejected`;
 * a network failure after `resilientFetch`'s retries, or a body cut off
 * mid-way → `unreachable`;
 * a 2xx whose body is not JSON, not the expected shape, or larger than
 * `MAX_BODY_BYTES` → `malformed`.
 * An empty 2xx body parses as `null`, which `z.unknown()` accepts.
 */
export async function requestEngine<T>(
  req: EngineRequest,
  schema: z.ZodType<T>,
): Promise<EngineResult<T>> {
  const payload = encodePayload(req);
  let res: Response;
  try {
    res = await resilientFetch(req.url, {
      method: req.method ?? 'GET',
      headers: {
        ...req.headers,
        accept: 'application/json',
        ...(payload ? { 'content-type': payload.type } : {}),
      },
      body: payload?.text,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      redirect: 'manual',
    });
  } catch (error) {
    return engineFail({ kind: 'unreachable', detail: error instanceof Error ? oneLine(error.message) : 'fetch failed' });
  }

  if (res.status === 401) return engineFail({ kind: 'unauthorized' });
  if (res.status === 403) {
    return engineFail({ kind: 'forbidden', detail: (await errorLine(res)) || FORBIDDEN_WITHOUT_BODY });
  }
  if (!res.ok) {
    return engineFail({ kind: 'rejected', status: res.status, detail: await errorLine(res) });
  }

  const read = await readBody(res);
  if (!read.ok) {
    return read.reason === 'tooLarge'
      ? engineFail({ kind: 'malformed', detail: `The engine answered with more than ${MAX_BODY_BYTES / (1024 * 1024)} MB.` })
      : engineFail({ kind: 'unreachable', detail: 'The answer was cut off before it ended.' });
  }
  const body = read.text.trim() === '' ? ({ ok: true, value: null } as const) : parseJson(read.text);
  if (!body.ok) return engineFail({ kind: 'malformed', detail: 'The engine answered with a body that is not JSON.' });

  const parsed = schema.safeParse(body.value);
  if (!parsed.success) {
    return engineFail({ kind: 'malformed', detail: oneLine(parsed.error.issues[0]?.message ?? 'unexpected shape') });
  }
  return engineOk(parsed.data);
}
