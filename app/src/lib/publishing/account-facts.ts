import type { Failure, Found } from '@/lib/action-result';
import type { PublishingPlatform } from '@/types/db';

import type { VimeoPrivacy } from './options/limits';
import type { PinterestBoard, TikTokCreator, YouTubeCategory, YouTubeLanguage } from './options/types';

/**
 * ── What a publish window reads of an account as it opens (ADR-155) ──────────
 *
 * Some platforms are asked something before a clip can be sent to an account: TikTok for the creator's settings (its
 * guidelines ask the post page to read them every time), Pinterest for the boards a Pin can go on, Vimeo for the
 * privacy views the account's plan allows, YouTube for the categories and the languages it offers. The window asks for
 * all of its accounts in one request (`read-account-facts.ts`), and each account answers by itself, so one that cannot
 * be read never hides the others.
 *
 * Pure and client-safe: the window and the server read the same names here.
 */

/** The platforms whose accounts a window reads something of; a platform with nothing to read is not here. */
export const FACT_PLATFORMS = ['tiktok', 'pinterest', 'vimeo', 'youtube'] as const satisfies readonly PublishingPlatform[];
export type FactPlatform = (typeof FACT_PLATFORMS)[number];

/** What is read of an account, by its platform. */
export type FactsOf = {
  readonly tiktok: { readonly creator: TikTokCreator };
  readonly pinterest: { readonly boards: readonly PinterestBoard[] };
  readonly vimeo: { readonly views: readonly VimeoPrivacy[] };
  readonly youtube: { readonly categories: readonly YouTubeCategory[]; readonly languages: readonly YouTubeLanguage[] };
};

/** One account's facts, named by its platform. */
export type AccountFacts = { readonly [P in FactPlatform]: { readonly platform: P } & FactsOf[P] }[FactPlatform];

/** The facts of one platform's account. */
export type FactsFor<P extends FactPlatform> = Extract<AccountFacts, { readonly platform: P }>;

/** Each account asked about, by its id: what was read of it, or why it could not be read. */
export type AccountFactsById = Readonly<Record<string, Found<AccountFacts> | Failure>>;

/** The most accounts one request asks about: as many as one clip can be sent to (`publishRequestSchema`). */
export const FACTS_ACCOUNTS_MAX = 10;

/** Whether a window reads anything of an account of this platform. */
export function hasFacts(platform: PublishingPlatform): platform is FactPlatform {
  return (FACT_PLATFORMS as readonly PublishingPlatform[]).includes(platform);
}
