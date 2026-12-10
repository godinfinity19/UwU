import type { MessageKey } from '@/lib/messages';
import type { PublishingPlatform } from '@/types/db';

/**
 * The platforms whose rules ask that a person chooses each post, each with our words for a clip that would go alone.
 * Pinterest's developer guidelines (read 2026-12-09): "if your app allows end users to schedule Pin publishing, the
 * end user must choose each Pin to be published". A clip for one of them never goes alone: the publisher refuses it
 * before anything is claimed, and an automation's timeline leaves it to its owner as a draft (BUG-49, ADR-156).
 * Client-safe.
 */
const CHOSEN_BY_PERSON: Readonly<Partial<Record<PublishingPlatform, MessageKey>>> = { pinterest: 'pub.err.pinterestAlone' };

/** Our words for why a clip cannot go alone to this platform; null where it may. */
export function aloneRefusal(platform: PublishingPlatform): MessageKey | null {
  return CHOSEN_BY_PERSON[platform] ?? null;
}
