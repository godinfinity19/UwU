import 'server-only';

import { z } from 'zod';

import { readCappedText } from '@/lib/net/capped-body';
import { resilientFetch } from '@/lib/net/resilient-fetch';
import type { PlatformError, PlatformResult } from '@/lib/publishing/platform-error';
import { limited, PLATFORM_POLICY } from '@/lib/publishing/policy';
import { oneLine } from '@/lib/text';

/**
 * ── One call to Meta's Graph API ─────────────────────────────────────────────
 *
 * Every call publishing makes to Meta goes through here (ADR-108), so the decisions are written once:
 *   · one API version for every call; v25.0 sunsets on 2028-07-29;
 *   · a token travels as `access_token` with its `appsecret_proof`, the HMAC of the token under the app's
 *     secret, so a token that leaks is of no use to someone without the secret;
 *   · a timeout and `redirect: 'manual'`, so a token is never replayed to the host a 3xx names;
 *   · a read is tried again after a network failure, a write never is: a post sent twice is two posts;
 *   · an answer read no further than 1 MB and parsed by a schema before anything uses it;
 *   · Meta's error object read into the few kinds a caller acts on: a token that no longer works is
 *     `expired` (connect again), a missing permission is `permission`, too many calls or posts is `limit`.
 * Nothing here logs a URL, a token or a body.
 */

export const GRAPH_VERSION = 'v25.0';

/** A Graph API object's id as Meta writes it, digits only: a Page, a video, a container, a test. */
export const GRAPH_ID = /^[0-9]{1,30}$/;
const GRAPH_ORIGIN = 'https://graph.facebook.com';
/** Meta's host for a video's bytes: every phase of a Page video's upload goes there (PRD-37). */
const GRAPH_VIDEO_ORIGIN = 'https://graph-video.facebook.com';

/** Which of Meta's hosts a call goes to: the Graph API's, or the one Meta takes a video's bytes on. */
export type GraphHost = 'graph' | 'video';

const originOf = (host: GraphHost = 'graph'): string => (host === 'video' ? GRAPH_VIDEO_ORIGIN : GRAPH_ORIGIN);

const REQUEST_TIMEOUT_MS = 15_000;
/** The most a Graph answer may weigh: a list of a person's Pages is the largest thing read. */
export const MAX_ANSWER_BYTES = 1024 * 1024;

/** Meta's refusals in every platform's kinds (`lib/publishing/platform-error.ts`, ADR-118). */
export type MetaError = PlatformError;

export type MetaResult<T> = PlatformResult<T>;

export function metaOk<T>(value: T): MetaResult<T> {
  return { ok: true, value };
}

export function metaFail<T>(error: MetaError): MetaResult<T> {
  return { ok: false, error };
}

/** A token, and the app secret its proof is made with. */
export type MetaAuth = { readonly token: string; readonly appSecret: string };

const graphErrorSchema = z.object({
  error: z.object({
    message: z.string().optional(),
    code: z.number().optional(),
    error_user_msg: z.string().optional(),
  }),
});

/** A token Meta no longer accepts (190), or a session that ended (102). */
const EXPIRED_CODES = new Set([102, 190]);
/**
 * Too many calls or posts: every code Meta names for a limit, each kept with its window in the policy record
 * (ADR-158), so a code is a limit and has its window in one place.
 */
const LIMIT_CODES: ReadonlySet<number> = new Set(Object.keys(PLATFORM_POLICY.meta.caps).map(Number));
/** A permission the app or the person lacks: 10, and the 200s. */
const isPermissionCode = (code: number): boolean => code === 10 || (code >= 200 && code <= 299);

/** What Meta's error answer means for the caller: its code decides, whatever the status. Exported for its tests. */
export function graphErrorOf(status: number, text: string, headers: Headers = new Headers()): MetaError {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  const shape = graphErrorSchema.safeParse(parsed);
  if (!shape.success) return { kind: 'rejected', status, code: null, detail: oneLine(text) || `HTTP ${status}` };
  const { message, code, error_user_msg: userMessage } = shape.data.error;
  const detail = oneLine(userMessage ?? message ?? '') || `HTTP ${status}`;
  if (code !== undefined && EXPIRED_CODES.has(code)) return { kind: 'expired', detail };
  if (code !== undefined && isPermissionCode(code)) return { kind: 'permission', detail };
  if (code !== undefined && LIMIT_CODES.has(code)) return limited(PLATFORM_POLICY.meta, code, detail, headers);
  return { kind: 'rejected', status, code: code ?? null, detail };
}


const toHex = (bytes: ArrayBuffer): string => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

/** `appsecret_proof`: HMAC-SHA256 of the token under the app's secret, as Meta asks for it. Exported for its tests. */
export async function appSecretProof(token: string, appSecret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(appSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(token)));
}

/** A Graph path after the version: letters, digits, underscores and slashes, so nothing a caller passes can add a query or climb. */
const GRAPH_PATH = /^\/[A-Za-z0-9_]+(\/[A-Za-z0-9_]+)*$/;

export type GraphCall = {
  readonly method: 'GET' | 'POST' | 'DELETE';
  /** the path after the version, e.g. `/me/accounts` */
  readonly path: string;
  /** the query of a read or a delete, the form of a write */
  readonly params?: Readonly<Record<string, string>>;
  readonly auth?: MetaAuth;
  /** the Graph API's host unless the call carries a video's upload */
  readonly host?: GraphHost;
};

/** Meta's answer, read no further than `MAX_ANSWER_BYTES` and parsed with `schema`. Exported for the upload, which answers the same way. */
export async function graphAnswer<T>(res: Response, schema: z.ZodType<T>): Promise<MetaResult<T>> {
  const read = await readCappedText(res, MAX_ANSWER_BYTES);
  if (!read.ok) {
    return metaFail(
      read.reason === 'tooLarge'
        ? { kind: 'malformed', detail: 'Meta answered with more than 1 MB.' }
        : { kind: 'unreachable', detail: 'The answer was cut off before it ended.' },
    );
  }
  if (!res.ok) return metaFail(graphErrorOf(res.status, read.text, res.headers));
  let body: unknown;
  try {
    body = JSON.parse(read.text);
  } catch {
    return metaFail({ kind: 'malformed', detail: 'Meta answered with a body that is not JSON.' });
  }
  const parsed = schema.safeParse(body);
  return parsed.success
    ? metaOk(parsed.data)
    : metaFail({ kind: 'malformed', detail: oneLine(parsed.error.issues[0]?.message ?? 'unexpected shape') });
}

/** Send one call to the Graph API and parse its answer with `schema`; every condition comes back as a value. */
export async function graphCall<T>(call: GraphCall, schema: z.ZodType<T>): Promise<MetaResult<T>> {
  if (!GRAPH_PATH.test(call.path)) return metaFail({ kind: 'malformed', detail: 'A Graph path was not one.' });
  const params = new URLSearchParams(call.params);
  if (call.auth) {
    params.set('access_token', call.auth.token);
    params.set('appsecret_proof', await appSecretProof(call.auth.token, call.auth.appSecret));
  }
  const url = new URL(`${originOf(call.host)}/${GRAPH_VERSION}${call.path}`);
  const init: RequestInit = {
    method: call.method,
    headers: { accept: 'application/json' },
    redirect: 'manual',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  };
  if (call.method === 'POST') init.body = params;
  else url.search = params.toString();

  let res: Response;
  try {
    // a read is tried again after a network failure; a write or a delete never is
    res = call.method === 'GET' ? await resilientFetch(url.toString(), init) : await fetch(url.toString(), init);
  } catch (error) {
    return metaFail({ kind: 'unreachable', detail: error instanceof Error ? oneLine(error.message) : 'fetch failed' });
  }
  return graphAnswer(res, schema);
}

/**
 * A file sent as a part of a multipart write: an image, or one window of a Page video's bytes (PRD-37); never a whole
 * clip, which goes through a resumable upload as a stream.
 */
export type GraphFile = { readonly field: string; readonly name: string; readonly type: string; readonly bytes: Uint8Array };

/** How long a multipart write may take unless the call says: an image of a few hundred kilobytes, never a minute. */
const MULTIPART_TIMEOUT_MS = 60_000;

/**
 * One multipart write to the Graph API: its fields, one file, and the token with its proof as fields of the same
 * form, on the host and within the time the call names. Never tried again, like every write.
 */
export async function graphMultipart<T>(
  call: {
    readonly path: string;
    readonly fields: Readonly<Record<string, string>>;
    readonly file: GraphFile;
    readonly auth: MetaAuth;
    readonly host?: GraphHost;
    readonly timeoutMs?: number;
  },
  schema: z.ZodType<T>,
): Promise<MetaResult<T>> {
  if (!GRAPH_PATH.test(call.path)) return metaFail({ kind: 'malformed', detail: 'A Graph path was not one.' });
  const form = new FormData();
  for (const [name, value] of Object.entries(call.fields)) form.set(name, value);
  form.set('access_token', call.auth.token);
  form.set('appsecret_proof', await appSecretProof(call.auth.token, call.auth.appSecret));
  form.set(call.file.field, new Blob([call.file.bytes], { type: call.file.type }), call.file.name);

  let res: Response;
  try {
    res = await fetch(`${originOf(call.host)}/${GRAPH_VERSION}${call.path}`, {
      method: 'POST',
      headers: { accept: 'application/json' },
      body: form,
      redirect: 'manual',
      signal: AbortSignal.timeout(call.timeoutMs ?? MULTIPART_TIMEOUT_MS),
    });
  } catch (error) {
    return metaFail({ kind: 'unreachable', detail: error instanceof Error ? oneLine(error.message) : 'fetch failed' });
  }
  return graphAnswer(res, schema);
}
