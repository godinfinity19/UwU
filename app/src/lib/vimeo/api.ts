import 'server-only';

import { z } from 'zod';

import type { PlatformError, PlatformResult } from '@/lib/publishing/platform-error';
import { platformCall, type PlatformCall } from '@/lib/publishing/platform-http';
import { limited, PLATFORM_POLICY } from '@/lib/publishing/policy';
import { oneLine } from '@/lib/text';

/**
 * ── One call to Vimeo's API (ADR-136) ────────────────────────────────────────
 *
 * Vimeo's pages (developer.vimeo.com, read 2026-11-25): every request names the API version it was written against
 * in its Accept header (3.4); an error answers `error`, `developer_message`, `error_code` and, for a parameter it
 * refused, `invalid_parameters`. An unrecognized token is HTTP 401 (code 8002), and Vimeo deletes a token it sees as
 * inactive, so a 401 is a sign-in to make again; HTTP 403 with code 4101, 4102 or 4104 is the account's yearly, weekly
 * or daily upload quota, reached.
 */

export const VIMEO_API = 'https://api.vimeo.com';
export const VIMEO_ACCEPT = 'application/vnd.vimeo.*+json;version=3.4';

/** The error codes of an upload quota reached: the account's yearly (or lifetime), weekly and daily totals. */
const QUOTA_CODES: ReadonlySet<number> = new Set([4101, 4102, 4104]);

const errorBody = z.object({
  error: z.string().max(2000).optional(),
  developer_message: z.string().max(2000).optional(),
  error_code: z.number().int().optional(),
  invalid_parameters: z
    .array(z.object({ field: z.string().max(200), developer_message: z.string().max(2000).optional() }))
    .max(20)
    .optional(),
});

/** The words of an error answer: its own, then each parameter it refused with Vimeo's reason. */
function wordsOf(body: z.infer<typeof errorBody>, status: number): string {
  const said = body.error ?? body.developer_message ?? '';
  const fields = (body.invalid_parameters ?? []).map((parameter) => `${parameter.field}: ${parameter.developer_message ?? 'refused'}`);
  return oneLine([said, fields.length > 0 ? `(${fields.join('; ')})` : ''].filter(Boolean).join(' ')) || `HTTP ${status}`;
}

/** What Vimeo's error answer means for the caller. Exported for its tests. */
export function vimeoErrorOf(status: number, text: string, headers: Headers = new Headers()): PlatformError {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = null;
  }
  const shape = errorBody.safeParse(parsed);
  const body = shape.success ? shape.data : {};
  const detail = wordsOf(body, status);
  if (status === 401) return { kind: 'expired', detail };
  if (status === 429) return limited(PLATFORM_POLICY.vimeo, body.error_code ?? null, detail, headers);
  if (status === 403 && body.error_code !== undefined && QUOTA_CODES.has(body.error_code)) return { kind: 'refused', reason: 'quota', detail };
  if (status === 403) return { kind: 'permission', detail };
  return { kind: 'rejected', status, code: body.error_code ?? null, detail };
}

export const bearer = (token: string): Record<string, string> => ({ authorization: `Bearer ${token}` });

/** A call to Vimeo's API with the person's token and the API version, its answer parsed with `schema`. */
export function vimeoCall<T>(token: string, call: Omit<PlatformCall, 'headers'>, schema: z.ZodType<T>): Promise<PlatformResult<T>> {
  return platformCall({ ...call, headers: { ...bearer(token), accept: VIMEO_ACCEPT } }, schema, vimeoErrorOf);
}

/** A user's and a video's id, as Vimeo hands them out at the end of their address: digits. */
export const VIMEO_ID = /^\d{1,20}$/;
