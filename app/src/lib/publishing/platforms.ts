import type { BuildState } from '@/lib/engines/registry';

/**
 * ── The social platforms clips are published to: built or soon ─────────────
 *
 * The Publishing page draws one tile per platform here (ADR-113, the owner's
 * Miro board, frame 01), and its "Soon" badge asks this file, never a page
 * (ADR-058). Only platforms the roadmap names are listed: the board's own rule
 * is never to claim a capability that is not verified, and a tile marked
 * "Soon" is a claim that it is coming. `platforms.test.ts` holds each entry to
 * the tree: a built platform's `home` under `app/src/lib/` has code, a soon
 * one's does not exist yet. Facebook and Instagram share one sign-in and one
 * client (`lib/meta`, ADR-108).
 *
 * Client-safe, and no copy: a brand name is a fact and stays with its entry.
 */

export const PLATFORM_ORDER = ['facebook', 'instagram', 'tiktok', 'youtube'] as const;
export type SocialPlatformId = (typeof PLATFORM_ORDER)[number];

export type PlatformEntry = {
  readonly id: SocialPlatformId;
  /** the brand, the same in every language */
  readonly name: string;
  readonly state: BuildState;
  /** the folder under `app/src/lib/` that holds the platform's client, or will */
  readonly home: string;
};

export const PLATFORM_REGISTRY = {
  facebook: { id: 'facebook', name: 'Facebook', state: 'built', home: 'meta' },
  instagram: { id: 'instagram', name: 'Instagram', state: 'built', home: 'meta' },
  // the roadmap's next two, in its order (ROADMAP, "After")
  tiktok: { id: 'tiktok', name: 'TikTok', state: 'soon', home: 'tiktok' },
  youtube: { id: 'youtube', name: 'YouTube', state: 'soon', home: 'youtube' },
} as const satisfies Record<SocialPlatformId, PlatformEntry>;

export function platformState(id: SocialPlatformId): BuildState {
  return PLATFORM_REGISTRY[id].state;
}

/** How a platform stands for an organisation: its accounts all connected, one of them needing a new sign-in, or none. */
export type PlatformStanding = 'connected' | 'attention' | 'none';

/** How a platform stands, from the organisation's accounts on it, and how many there are. */
export function standingOf(
  accounts: readonly { readonly platform: string; readonly status: 'connected' | 'error' }[],
  id: SocialPlatformId,
): { readonly standing: PlatformStanding; readonly count: number } {
  const mine = accounts.filter((account) => account.platform === id);
  if (mine.length === 0) return { standing: 'none', count: 0 };
  return { standing: mine.some((account) => account.status === 'error') ? 'attention' : 'connected', count: mine.length };
}
