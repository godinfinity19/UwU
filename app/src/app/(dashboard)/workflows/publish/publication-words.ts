import type { MessageKey } from '@/lib/messages';
import type { Tone } from '@/components/ui/Pill';
import type { PublicationStatus } from '@/types/db';

/**
 * ── How a publication stands, in the product's words (ADR-108, ADR-117) ──────
 *
 * One table for every place a publication is named: under a clip, in the window that sent it, and on the Processing
 * page, so the three can never say different things of the same row. Client-safe.
 */

export const STATE_TONE = {
  scheduled: 'neutral',
  uploading: 'info',
  processing: 'info',
  testing: 'info',
  published: 'ok',
  draft: 'neutral',
  failed: 'bad',
  cancelled: 'muted',
} as const satisfies Record<PublicationStatus, Tone>;

/** The states a platform still holds a publication in: the page asks again while one is in them. */
export const MOVING: readonly PublicationStatus[] = ['uploading', 'processing', 'testing'];

export const isMoving = (status: PublicationStatus): boolean => MOVING.includes(status);

/** The words a publication's row may keep for its failure (`lib/publishing/meta-flow.ts`, `publisher.ts`). */
const KEPT_ERRORS = [
  'pub.err.expired',
  'pub.err.permission',
  'pub.err.limit',
  'pub.err.unreachable',
  'pub.err.rejected',
  'pub.err.clip',
  'pub.err.noOptions',
] as const satisfies readonly MessageKey[];

/** A row's kept error as our words; anything else reads as the platform's plain refusal. */
export function failureWords(kept: string | null): (typeof KEPT_ERRORS)[number] {
  return KEPT_ERRORS.find((key) => key === kept) ?? 'pub.err.rejected';
}
