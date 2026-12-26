import { isMessageKey, type MessageKey } from '@/lib/messages';
import type { Tone } from '@/components/ui/Pill';
import type { PublicationStatus, PublishingPlatform } from '@/types/db';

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

/**
 * A publication's state in our words. A draft is named by where it waits: on a Facebook Page, or in the creator's
 * TikTok inbox to be finished and posted there (ADR-126); a draft whose account is gone reads as a Page's.
 */
export function stateWords(status: PublicationStatus, platform: PublishingPlatform | null): MessageKey {
  if (status === 'draft' && platform === 'tiktok') return 'pubstate.inbox';
  return `pubstate.${status}`;
}

/** The states a platform still holds a publication in: the page asks again while one is in them. */
export const MOVING: readonly PublicationStatus[] = ['uploading', 'processing', 'testing'];

export const isMoving = (status: PublicationStatus): boolean => MOVING.includes(status);

/**
 * Why a publication waiting for its time has that time: one the scheduler sent back to wait for its platform's limit
 * keeps the limit as its error (ADR-158), and one its server held back keeps the handover (ADR-199); any other waits
 * for the time it was given, with nothing more to say.
 */
export function waitingWords(status: PublicationStatus, kept: string | null): 'pub.wait.limit' | 'err.handover' | null {
  if (status !== 'scheduled') return null;
  if (kept === 'err.handover') return 'err.handover';
  return kept === 'pub.err.limit' ? 'pub.wait.limit' : null;
}

/** Why a publication failed: the reason its row kept, or the platform's plain refusal for a word this version does not know. */
export const failureWords = (kept: string | null): MessageKey => (kept !== null && isMessageKey(kept) ? kept : 'pub.err.rejected');
