import 'server-only';

import { z } from 'zod';

import { platformFail, platformOk, type PlatformError, type PlatformResult } from '@/lib/publishing/platform-error';
import { platformCall, type PlatformCall } from '@/lib/publishing/platform-http';
import { limited, PLATFORM_POLICY } from '@/lib/publishing/policy';
import { oneLine } from '@/lib/text';

/**
 * ── One call to Snap's business API (ADR-119) ────────────────────────────────
 *
 * The Public Profile API (developers.snap.com, read 2026-11-18) answers every call with `request_id` and
 * `request_status` (`SUCCESS`, `ERROR` or `PARTIAL`), and an error with `error_code`, `debug_message` and
 * `display_message`; Snap's OAuth endpoint answers `error` and `error_description`. Both read into the shared kinds
 * here. A call has worked only when its status says `SUCCESS`, whatever its HTTP status.
 */

export const SNAP_API = 'https://businessapi.snapchat.com';
const SNAP_HOST = 'businessapi.snapchat.com';

/** A public profile's id as Snap hands it out, checked before it is written into any address. */
export const SNAP_PROFILE_ID = /^[A-Za-z0-9_-]{1,128}$/;

/** An address under a public profile on Snap's business API, or null when the id is not one Snap hands out. */
export function profileUrl(profileId: string, rest: string): string | null {
  return SNAP_PROFILE_ID.test(profileId) ? `${SNAP_API}/v1/public_profiles/${profileId}/${rest}` : null;
}

const PERMISSION_CODES = new Set(['AUTHORIZATION_PERMISSION_DENIED', 'PERMISSION_DENIED', 'FORBIDDEN']);
const LIMIT_CODES = new Set(['RATE_LIMIT_EXCEEDED', 'TOO_MANY_REQUESTS']);
const EXPIRED_OAUTH = new Set(['invalid_grant', 'invalid_token', 'unauthorized_client']);

const errorBody = z.object({
  error_code: z.string().max(200).optional(),
  debug_message: z.string().max(2000).optional(),
  display_message: z.string().max(2000).optional(),
  error: z.string().max(200).optional(),
  error_description: z.string().max(2000).optional(),
});

/** What Snap's error answer means for the caller, its API's and its OAuth endpoint's both. Exported for its tests. */
export function snapErrorOf(status: number, text: string, headers: Headers = new Headers()): PlatformError {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  const shape = errorBody.safeParse(parsed);
  const body = shape.success ? shape.data : {};
  const code = body.error_code ?? body.error ?? '';
  const detail = oneLine([code, body.debug_message ?? body.error_description ?? body.display_message].filter(Boolean).join(': ')) || `HTTP ${status}`;
  if (status === 401 || EXPIRED_OAUTH.has(code)) return { kind: 'expired', detail };
  if (status === 429 || LIMIT_CODES.has(code)) return limited(PLATFORM_POLICY.snapchat, code, detail, headers);
  if (status === 403 || PERMISSION_CODES.has(code)) return { kind: 'permission', detail };
  return { kind: 'rejected', status, code: null, detail };
}

const envelope = z.looseObject({ request_status: z.string().max(40).optional() });

/** A call to Snap's business API whose answer is parsed with `schema` once its `request_status` says `SUCCESS`. */
export async function snapCall<T>(call: PlatformCall, schema: z.ZodType<T>): Promise<PlatformResult<T>> {
  const answer = await platformCall(call, envelope, snapErrorOf);
  if (!answer.ok) return answer;
  const status = answer.value.request_status;
  if (status !== undefined && status !== 'SUCCESS') return platformFail(snapErrorOf(200, JSON.stringify(answer.value)));
  const parsed = schema.safeParse(answer.value);
  if (!parsed.success) return platformFail({ kind: 'malformed', detail: oneLine(parsed.error.issues[0]?.message ?? 'unexpected shape') });
  return platformOk(parsed.data);
}

/**
 * Whether a path Snap handed back (an upload part's address) is one on its own business host, before a token or a
 * clip is sent to it; the full address, or null. Exported for its tests.
 */
export function snapPath(path: string): string | null {
  // a path (region-prefixed, as Snap's archived notes say) and an optional query; the host check below is the lock
  if (!/^\/[A-Za-z0-9/_.~%-]{1,512}(\?[A-Za-z0-9=&/_.~%-]{0,512})?$/.test(path) || path.includes('..')) return null;
  const url = new URL(path, SNAP_API);
  return url.protocol === 'https:' && url.hostname === SNAP_HOST ? url.toString() : null;
}

export const bearer = (token: string): Record<string, string> => ({ authorization: `Bearer ${token}` });
