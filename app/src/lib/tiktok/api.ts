import 'server-only';

import { z } from 'zod';

import { platformFail, platformOk, type PlatformError, type PlatformResult } from '@/lib/publishing/platform-error';
import { platformCall, type PlatformCall } from '@/lib/publishing/platform-http';
import { limited, PLATFORM_POLICY } from '@/lib/publishing/policy';
import { oneLine } from '@/lib/text';

/**
 * ── One call to TikTok's API (ADR-118) ───────────────────────────────────────
 *
 * TikTok answers `{ data, error: { code, message, log_id } }`, and some refusals come with HTTP 200: a call has worked
 * only when `error.code` is `ok`. Its codes read into the shared kinds here (developers.tiktok.com, the Direct Post
 * and creator info references, read 2026-11-18): an invalid token is `expired`, a scope not granted is `permission`,
 * too many posts or calls is `limit`, and three refusals have words of their own.
 */

export const TIKTOK_API = 'https://open.tiktokapis.com';

const EXPIRED_CODES = new Set(['access_token_invalid', 'invalid_grant', 'token_expired']);
const PERMISSION_CODES = new Set(['scope_not_authorized', 'access_denied', 'scope_permission_missed']);
const LIMIT_CODES = new Set(['rate_limit_exceeded', 'spam_risk_too_many_posts', 'spam_risk_too_many_pending_share', 'reached_active_user_cap']);

/** A TikTok error code read as the shared kinds. Exported for its tests. */
export function tiktokCodeError(code: string, message: string, status: number, headers: Headers = new Headers()): PlatformError {
  const detail = oneLine(message ? `${code}: ${message}` : code);
  if (EXPIRED_CODES.has(code)) return { kind: 'expired', detail };
  if (PERMISSION_CODES.has(code)) return { kind: 'permission', detail };
  if (LIMIT_CODES.has(code)) return limited(PLATFORM_POLICY.tiktok, code, detail, headers);
  if (code === 'unaudited_client_can_only_post_to_private_accounts') return { kind: 'refused', reason: 'private-only', detail };
  if (code === 'privacy_level_option_mismatch') return { kind: 'refused', reason: 'privacy-mismatch', detail };
  if (code === 'spam_risk_user_banned_from_posting') return { kind: 'refused', reason: 'banned', detail };
  return { kind: 'rejected', status, code: null, detail };
}

const errorBody = z.object({
  error: z.union([
    z.object({ code: z.string().max(200), message: z.string().max(2000).optional() }),
    z.string().max(200),
  ]),
  error_description: z.string().max(2000).optional(),
});

/** What TikTok's error answer means for the caller, whatever the HTTP status. Exported for its tests. */
export function tiktokErrorOf(status: number, text: string, headers: Headers = new Headers()): PlatformError {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  const shape = errorBody.safeParse(parsed);
  if (shape.success) {
    const { error, error_description: description } = shape.data;
    return typeof error === 'string'
      ? tiktokCodeError(error, description ?? '', status, headers)
      : tiktokCodeError(error.code, error.message ?? '', status, headers);
  }
  if (status === 401) return { kind: 'expired', detail: `HTTP ${status}` };
  // TikTok answers a call over its rate with 429 and this code
  if (status === 429) return limited(PLATFORM_POLICY.tiktok, 'rate_limit_exceeded', `HTTP ${status}`, headers);
  return { kind: 'rejected', status, code: null, detail: oneLine(text) || `HTTP ${status}` };
}

/** A call to TikTok's API whose `data` is parsed with `schema` once `error.code` says `ok`. */
export async function tiktokCall<T>(call: PlatformCall, schema: z.ZodType<T>): Promise<PlatformResult<T>> {
  const answer = await platformCall(
    call,
    z.object({ data: z.unknown().optional(), error: z.object({ code: z.string().max(200), message: z.string().max(2000).optional() }) }),
    tiktokErrorOf,
  );
  if (!answer.ok) return answer;
  const { error, data } = answer.value;
  if (error.code !== 'ok') return platformFail(tiktokCodeError(error.code, error.message ?? '', 200));
  const parsed = schema.safeParse(data);
  if (!parsed.success) return platformFail({ kind: 'malformed', detail: oneLine(parsed.error.issues[0]?.message ?? 'unexpected shape') });
  return platformOk(parsed.data);
}

export const bearer = (token: string): Record<string, string> => ({ authorization: `Bearer ${token}` });
