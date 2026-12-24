import { z } from 'zod';

import type { PlatformError } from '@/lib/publishing/platform-error';
import { limited, PLATFORM_POLICY } from '@/lib/publishing/policy';
import { oneLine } from '@/lib/text';
import { googleErrorOf } from '@/lib/youtube/google';

/**
 * ── What the Data Portability API refuses, in the platforms' shared kinds ────
 *
 * Google's own reader (`googleErrorOf`) reads all of it but the refusal of an export already taken, whose ErrorInfo
 * says which access refused, which jobs exist and when the next may start (developers.google.com/data-portability,
 * user-guide/time-based and quickstart, read 2026-12-24). It is known by that detail, never by the status, which
 * Google's pages give two ways. Not read from a live refusal yet: how `previous_job_ids` separates several ids, so a
 * list in brackets or quotes is read too.
 */

export type ExportAccess = 'time-based' | 'one-time';

/** A job's id, as far as it can stand in a path as one segment of its own. */
export const archiveJobId = z.string().max(256).regex(/^(?!\.{1,2}$)[\x21-\x7e]+$/);

/** An export already taken: a time-based grant waits until `retryAt`; a one-time grant needs a reset and a new consent. */
export type ExportLimit = Extract<PlatformError, { kind: 'limit' }> & {
  readonly access: ExportAccess;
  /** the jobs already started, so one whose start answer was lost can still be followed */
  readonly previousJobIds: readonly string[];
};

const DOMAIN = 'dataportability.googleapis.com';
const ACCESS_OF_REASON = new Map<string, ExportAccess>([
  ['RESOURCE_EXHAUSTED_TIME_BASED', 'time-based'],
  ['RESOURCE_EXHAUSTED_ONE_TIME', 'one-time'],
]);
/** The window Google's page states: the longest wait, and the whole of it when the refusal's own time cannot be read (ADR-158). */
const EXPORT_WINDOW_MS = 24 * 60 * 60_000;

const detailedRefusal = z.object({
  error: z.object({
    message: z.string().max(2000),
    details: z
      .array(
        z.object({
          reason: z.string().max(100).optional(),
          domain: z.string().max(100).optional(),
          // a detail of the refusal that cannot be read must not hide the refusal
          metadata: z
            .object({ timestamp_after_24hrs: z.string().max(64).optional().catch(undefined), previous_job_ids: z.string().max(16_000).optional().catch(undefined) })
            .optional(),
        }),
      )
      .max(20),
  }),
});

function exportLimitOf(text: string): ExportLimit | null {
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return null;
  }
  const refusal = detailedRefusal.safeParse(body);
  if (!refusal.success) return null;
  const { message, details } = refusal.data.error;
  const info = details.find((detail) => detail.domain === DOMAIN && ACCESS_OF_REASON.has(detail.reason ?? ''));
  const access = ACCESS_OF_REASON.get(info?.reason ?? '');
  if (!access) return null;
  const previousJobIds = (info?.metadata?.previous_job_ids ?? '').split(/[\s,[\]"]+/).filter((id) => archiveJobId.safeParse(id).success);
  const limit = { kind: 'limit', detail: oneLine(message), access, previousJobIds } as const;
  if (access === 'one-time') return limit;
  const named = Date.parse(info?.metadata?.timestamp_after_24hrs ?? '');
  const windowEnd = Date.now() + EXPORT_WINDOW_MS;
  return { ...limit, retryAt: Number.isFinite(named) ? Math.min(named, windowEnd) : windowEnd };
}

/** The error reader of every Data Portability call. */
export function portabilityErrorOf(status: number, text: string, headers: Headers): PlatformError {
  const exportLimit = exportLimitOf(text);
  if (exportLimit) return exportLimit;
  const error = googleErrorOf(status, text, headers);
  return status === 429 ? limited(PLATFORM_POLICY.google, null, error.detail, headers) : error;
}

/** Whether a refusal is this API's "that export was already taken", with what it says beyond a limit. */
export function isExportLimit(error: PlatformError): error is ExportLimit {
  return error.kind === 'limit' && 'access' in error;
}
