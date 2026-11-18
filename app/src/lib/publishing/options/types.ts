import type { CountryCode } from './countries';
import type { AbGoal, TrialMode } from './limits';

/**
 * ── What the publish window sends, per platform ──────────────────────────────
 *
 * Plain types, client-safe: the window builds them and the server's schemas (`schema.ts`) check them before any
 * of it reaches a platform. Hashtags and account names travel without their # and @.
 */

/** One more version of a Facebook Reel in an A/B test: its own title and description (its cover comes as a file). */
export type AbVersion = { readonly title: string; readonly description: string };

export type FacebookOptions = {
  readonly title: string;
  readonly description: string;
  readonly hashtags: readonly string[];
  /** the countries the Reel is kept to; none keeps it to no country */
  readonly countries: readonly CountryCode[];
  /** the youngest age the Reel is shown to, or null for no restriction */
  readonly minAge: 13 | 15 | 18 | 21 | 25 | null;
  readonly aiLabel: boolean;
  /** left on the Page as a draft for a person to publish, instead of published */
  readonly draft: boolean;
  /** a cover image comes with the request as the file `cover` */
  readonly cover: boolean;
  /** an A/B test of the Reel against 1 to 3 more versions, judged by `goal` for `minutes` */
  readonly abTest: { readonly goal: AbGoal; readonly minutes: number; readonly versions: readonly AbVersion[] } | null;
};

export type InstagramOptions = {
  readonly caption: string;
  readonly hashtags: readonly string[];
  readonly shareToFeed: boolean;
  readonly collaborators: readonly string[];
  readonly peopleTags: readonly string[];
  /** the frame of the clip the cover is, in milliseconds, or null for Instagram's own choice */
  readonly coverAtMs: number | null;
  readonly audioName: string;
  readonly trial: TrialMode;
  readonly aiLabel: boolean;
};

/** Now, or at a time (an ISO instant with its offset) in the schedule window. */
export type PublishWhen = { readonly mode: 'now' } | { readonly mode: 'schedule'; readonly at: string };

/** One clip of a run, to the accounts chosen, with each platform's own fields and one time for all. */
export type PublishRequest = {
  readonly runId: string;
  readonly clip: number;
  readonly accountIds: readonly string[];
  readonly when: PublishWhen;
  readonly facebook: FacebookOptions | null;
  readonly instagram: InstagramOptions | null;
};
