import type { MessageKey } from '@/lib/messages';

import { stripQueries } from '../observability/error-reporting';

/**
 * ── What a platform answered when it would not do what was asked (ADR-108, ADR-118) ──
 *
 * Every platform's refusal in the same few kinds, so the publisher reads Meta, Google and TikTok alike: a sign-in
 * that no longer works marks the account, a limit and a permission are the person's to know, and the platform's own
 * words go to the server's log, never to a page (ADR-087). Client-safe and zod-free.
 */

/** A refusal with words of its own, beyond the shared kinds. */
export type PlatformRefusal =
  /** TikTok before its review: only a private account may post, and only to itself */
  | 'private-only'
  /** TikTok: the privacy chosen is not one the account offers now */
  | 'privacy-mismatch'
  /** the platform has stopped this account from posting */
  | 'banned'
  /** the account has no upload room left on the platform for now (Vimeo's daily, weekly or total quota) */
  | 'quota';

export type PlatformError =
  | { readonly kind: 'unreachable'; readonly detail: string }
  | { readonly kind: 'expired'; readonly detail: string }
  | { readonly kind: 'permission'; readonly detail: string }
  /** `retryAt`: when the platform may be asked again (ms since the epoch), when its answer or its page says (`policy.ts`) */
  | { readonly kind: 'limit'; readonly detail: string; readonly retryAt?: number }
  | { readonly kind: 'refused'; readonly reason: PlatformRefusal; readonly detail: string }
  | { readonly kind: 'rejected'; readonly status: number; readonly code: number | null; readonly detail: string }
  | { readonly kind: 'malformed'; readonly detail: string };

export type PlatformResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: PlatformError };

export function platformOk<T>(value: T): PlatformResult<T> {
  return { ok: true, value };
}

export function platformFail<T>(error: PlatformError): PlatformResult<T> {
  return { ok: false, error };
}

/** The refusals that leave nothing in doubt: a kind this list does not name is one after which the platform may have it. */
const SAID_NO: ReadonlySet<PlatformError['kind']> = new Set(['expired', 'permission', 'limit', 'refused']);

/**
 * Whether the platform itself said no. One that did not answer, broke on it (5xx) or said something nobody could read
 * may have taken what it was sent all the same.
 */
export function saidNo(error: PlatformError): boolean {
  if (error.kind === 'rejected') return error.status < 500;
  return SAID_NO.has(error.kind);
}

/** What a platform said, in its own words, under the kind of refusal it is. */
function saidBy(error: PlatformError): string {
  if (error.kind === 'rejected') {
    const code = error.code === null ? '' : `, code ${error.code}`;
    return `rejected (HTTP ${error.status}${code}): ${error.detail}`;
  }
  if (error.kind === 'refused') return `refused (${error.reason}): ${error.detail}`;
  if (error.kind === 'limit' && error.retryAt !== undefined) return `limit (until ${new Date(error.retryAt).toISOString()}): ${error.detail}`;
  return `${error.kind}: ${error.detail}`;
}

/**
 * A refusal as the server's log keeps it: the platform's own words, with the status and the code when it gave them.
 * A request that never reached the platform keeps its words, which say where it was lost (a bare kind hid which
 * request of an upload failed, BUG-61). Every address in the line is cut at its query, where a read carries its token
 * (BUG-32) and a clip handed to a platform its ticket (ADR-172). Every line that logs a refusal is written by it.
 */
export function platformLogLine(error: PlatformError): string {
  return stripQueries(saidBy(error));
}

const REFUSAL_WORDS = {
  'private-only': 'pub.err.privateOnly',
  'privacy-mismatch': 'pub.err.privacyMismatch',
  banned: 'pub.err.banned',
  quota: 'pub.err.quota',
} as const satisfies Record<PlatformRefusal, MessageKey>;

/** The words for each kind of refusal, also what a publication's row keeps as its error. */
export function platformErrorKey(error: PlatformError): MessageKey {
  switch (error.kind) {
    case 'expired':
      return 'pub.err.expired';
    case 'permission':
      return 'pub.err.permission';
    case 'limit':
      return 'pub.err.limit';
    case 'unreachable':
      return 'pub.err.unreachable';
    case 'refused':
      return REFUSAL_WORDS[error.reason];
    default:
      return 'pub.err.rejected';
  }
}
