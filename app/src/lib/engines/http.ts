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

/** What a 403 with an empty body is reported as — the status, so the line is never blank. */
const FORBIDDEN_WITHOUT_BODY = 'HTTP 403';

export type EngineRequest = {
  readonly url: string;
  readonly method?: 'GET' | 'POST' | 'DELETE';
  readonly headers: Readonly<Record<string, string>>;
  /** serialised as JSON when present */
  readonly body?: unknown;
};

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

/**
 * Send one request and parse the answer with `schema`.
 * 401 → `unauthorized` (the key is not accepted); 403 → `forbidden` with the
 * engine's own line (the key is, this request is not — a missing scope or a
 * plan without API access, which a "check your key" message would misdirect);
 * any other non-2xx (3xx included) → `rejected`;
 * a network failure after `resilientFetch`'s retries → `unreachable`;
 * a 2xx whose body is not JSON or not the expected shape → `malformed`.
 * An empty 2xx body parses as `null`, which `z.unknown()` accepts.
 */
export async function requestEngine<T>(
  req: EngineRequest,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
): Promise<EngineResult<T>> {
  let res: Response;
  try {
    res = await resilientFetch(req.url, {
      method: req.method ?? 'GET',
      headers: {
        ...req.headers,
        accept: 'application/json',
        ...(req.body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: req.body !== undefined ? JSON.stringify(req.body) : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      redirect: 'manual',
    });
  } catch (error) {
    return engineFail({ kind: 'unreachable', detail: error instanceof Error ? oneLine(error.message) : 'fetch failed' });
  }

  if (res.status === 401) return engineFail({ kind: 'unauthorized' });
  if (res.status === 403) {
    return engineFail({ kind: 'forbidden', detail: errorDetail(await res.text().catch(() => '')) || FORBIDDEN_WITHOUT_BODY });
  }
  if (!res.ok) {
    return engineFail({ kind: 'rejected', status: res.status, detail: errorDetail(await res.text().catch(() => '')) });
  }

  const text = await res.text().catch(() => '');
  const body = text.trim() === '' ? ({ ok: true, value: null } as const) : parseJson(text);
  if (!body.ok) return engineFail({ kind: 'malformed', detail: 'The engine answered with a body that is not JSON.' });

  const parsed = schema.safeParse(body.value);
  if (!parsed.success) {
    return engineFail({ kind: 'malformed', detail: oneLine(parsed.error.issues[0]?.message ?? 'unexpected shape') });
  }
  return engineOk(parsed.data);
}
