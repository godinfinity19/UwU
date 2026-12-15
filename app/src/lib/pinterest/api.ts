import 'server-only';

import { z } from 'zod';

import type { PlatformError, PlatformResult } from '@/lib/publishing/platform-error';
import { platformCall, type PlatformCall } from '@/lib/publishing/platform-http';
import { limited, PLATFORM_POLICY } from '@/lib/publishing/policy';
import { oneLine } from '@/lib/text';

/**
 * ── One call to Pinterest's API v5 (ADR-121) ─────────────────────────────────
 *
 * Pinterest's pages (developers.pinterest.com, read 2026-11-18) answer an error with `code` and `message`; an ended or
 * revoked token is HTTP 401 with code 2, and its OAuth endpoint answers `error` and `error_description`. A 403 is a
 * refusal of the account's permission, `PINNER_DATA_ACCESS_DENIED` among them (an app registered after 2026-09-14
 * reaching a person's account without Pinterest's authorization).
 */

export const PINTEREST_API = 'https://api.pinterest.com';

const errorBody = z.object({
  code: z.number().int().optional(),
  message: z.string().max(2000).optional(),
  error: z.string().max(200).optional(),
  error_description: z.string().max(2000).optional(),
});

/** What Pinterest's error answer means for the caller, its API's and its OAuth endpoint's both. Exported for its tests. */
export function pinterestErrorOf(status: number, text: string, headers: Headers = new Headers()): PlatformError {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  const shape = errorBody.safeParse(parsed);
  const body = shape.success ? shape.data : {};
  const words = body.message ?? body.error_description ?? '';
  const detail = oneLine([body.error ?? (body.code === undefined ? '' : `code ${body.code}`), words].filter(Boolean).join(': ')) || `HTTP ${status}`;
  if (status === 401 || body.error === 'invalid_grant') return { kind: 'expired', detail };
  if (status === 429) return limited(PLATFORM_POLICY.pinterest, null, detail, headers);
  if (status === 403) return { kind: 'permission', detail };
  return { kind: 'rejected', status, code: body.code ?? null, detail };
}

/** A call to Pinterest's API, its answer parsed with `schema`. */
export function pinterestCall<T>(call: PlatformCall, schema: z.ZodType<T>): Promise<PlatformResult<T>> {
  return platformCall(call, schema, pinterestErrorOf);
}

export const bearer = (token: string): Record<string, string> => ({ authorization: `Bearer ${token}` });

/** A board's, a Pin's and an uploaded media's id, as Pinterest hands them out: digits. */
export const PINTEREST_ID = /^\d{1,30}$/;
