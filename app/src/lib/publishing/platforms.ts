import type { BuildState } from '@/lib/engines/registry';

/**
 * ── The social platforms clips are published to: built or soon ─────────────
 *
 * The Publishing page and the Customise window's publishing part draw one tile per
 * platform here (ADR-113, ADR-114), and a "Soon" badge asks this file, never a
 * page (ADR-058). Every platform the product means to publish to is listed, by
 * the owner's word of 2026-11-16: the built ones work, and the others are
 * shown locked. `platforms.test.ts` holds each entry to the tree: a built
 * platform's `home` under `app/src/lib/` has code, a soon one's does not exist
 * yet. Facebook and Instagram share one sign-in and one client (`lib/meta`,
 * ADR-108).
 *
 * Client-safe, and no copy: a brand name is a fact and stays with its entry.
 */

export const PLATFORM_ORDER = [
  'facebook',
  'instagram',
  'tiktok',
  'youtube',
  'x',
  'linkedin',
  'snapchat',
  'pinterest',
  'threads',
  'vimeo',
  'dailymotion',
  'reddit',
  'rumble',
] as const;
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
  // the roadmap's next two, built at the owner's word of 2026-11-18 (ADR-118)
  tiktok: { id: 'tiktok', name: 'TikTok', state: 'built', home: 'tiktok' },
  youtube: { id: 'youtube', name: 'YouTube', state: 'built', home: 'youtube' },
  // built at the owner's word of 2026-11-18 (ADR-119…ADR-121)
  snapchat: { id: 'snapchat', name: 'Snapchat', state: 'built', home: 'snapchat' },
  x: { id: 'x', name: 'X', state: 'built', home: 'x' },
  pinterest: { id: 'pinterest', name: 'Pinterest', state: 'built', home: 'pinterest' },
  // listed by the owner's word (ADR-114 #8), each locked until its client is written
  linkedin: { id: 'linkedin', name: 'LinkedIn', state: 'soon', home: 'linkedin' },
  threads: { id: 'threads', name: 'Threads', state: 'soon', home: 'threads' },
  // listed by the owner's word of 2026-11-25 (ADR-135, docs/research/integrations-thirteen-services.md): Vimeo signs in
  // with OAuth and uploads by tus, built the same day at his word (ADR-136); Dailymotion's API v2 takes a private key
  // the customer makes in their own Studio
  vimeo: { id: 'vimeo', name: 'Vimeo', state: 'built', home: 'vimeo' },
  dailymotion: { id: 'dailymotion', name: 'Dailymotion', state: 'soon', home: 'dailymotion' },
  // each waits for its owner's approval first: Reddit's written approval for commercial use, a Rumble token from its
  // business development (ISSUES PRD-40, PRD-41)
  reddit: { id: 'reddit', name: 'Reddit', state: 'soon', home: 'reddit' },
  rumble: { id: 'rumble', name: 'Rumble', state: 'soon', home: 'rumble' },
} as const satisfies Record<SocialPlatformId, PlatformEntry>;

export function platformState(id: SocialPlatformId): BuildState {
  return PLATFORM_REGISTRY[id].state;
}

/** The platforms whose people know an account by its @name; a Page and a channel go by their name. */
const KNOWN_BY_HANDLE: ReadonlySet<string> = new Set(['instagram', 'tiktok', 'x']);

/** An account as a person reads it: by its @name where its platform's people know it so, otherwise by its name. */
export function shownAccountName(account: { readonly platform: string; readonly name: string; readonly handle: string | null }): string {
  return KNOWN_BY_HANDLE.has(account.platform) && account.handle ? `@${account.handle}` : account.name;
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
