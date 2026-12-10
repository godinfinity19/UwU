import 'server-only';

import { z } from 'zod';

import type { PlatformError, PlatformResult } from '@/lib/publishing/platform-error';
import { platformCall, type PlatformCall } from '@/lib/publishing/platform-http';
import { limited, PLATFORM_POLICY } from '@/lib/publishing/policy';
import { oneLine } from '@/lib/text';

/**
 * ── One call to X's API v2 (ADR-120) ─────────────────────────────────────────
 *
 * X's pages (docs.x.com, read 2026-11-18) answer an error as a problem (`title`, `detail`, `type`, sometimes
 * `errors`), and its OAuth endpoints as `error` and `error_description`. Both read into the shared kinds here. A
 * refusal of the post itself (a duplicate, a video past the account's limit) is X's 403 and stays a refusal, our
 * word for it on the page and X's in the log; only a 403 X names as the client's is a permission.
 */

export const X_API = 'https://api.x.com';

const EXPIRED_OAUTH = new Set(['invalid_grant', 'invalid_token']);

const errorBody = z.object({
  title: z.string().max(300).optional(),
  detail: z.string().max(2000).optional(),
  type: z.string().max(300).optional(),
  errors: z.array(z.object({ message: z.string().max(2000).optional() })).max(10).optional(),
  error: z.string().max(200).optional(),
  error_description: z.string().max(2000).optional(),
});

/** What X's error answer means for the caller, its API's and its OAuth endpoints' both. Exported for its tests. */
export function xErrorOf(status: number, text: string, headers: Headers = new Headers()): PlatformError {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  const shape = errorBody.safeParse(parsed);
  const body = shape.success ? shape.data : {};
  const words = body.detail ?? body.error_description ?? body.errors?.[0]?.message ?? '';
  const detail = oneLine([body.error ?? body.title, words].filter(Boolean).join(': ')) || `HTTP ${status}`;
  if (status === 401 || (body.error !== undefined && EXPIRED_OAUTH.has(body.error))) return { kind: 'expired', detail };
  // 402: the installation's credits are spent (X's API is sold per use); 429: too many calls
  if (status === 429 || status === 402) return limited(PLATFORM_POLICY.x, null, detail, headers);
  if (status === 403 && body.type?.endsWith('/client-forbidden')) return { kind: 'permission', detail };
  return { kind: 'rejected', status, code: null, detail };
}

/** A call to X's API, its answer parsed with `schema`. */
export function xCall<T>(call: PlatformCall, schema: z.ZodType<T>): Promise<PlatformResult<T>> {
  return platformCall(call, schema, xErrorOf);
}

export const bearer = (token: string): Record<string, string> => ({ authorization: `Bearer ${token}` });

/** A post's id and an uploaded media's, as X hands them out: a 64-bit number, kept as text. */
export const X_ID = /^[0-9]{1,20}$/;
