import type { MessageKey } from '@/lib/messages';
import type { Door } from '@/lib/templates/content-repost/engine';
import type { PublicationStatus } from '@/types/db';

import type { ReachableAccount } from '../accounts';
import type {
  FacebookOptions,
  InstagramOptions,
  PinterestOptions,
  PublishWhen,
  SnapchatOptions,
  StoryDelivery,
  TikTokOptions,
  VimeoOptions,
  XOptions,
  YouTubeOptions,
} from '../options/types';
import type { InFlight } from '../publications';

/**
 * ── One platform's way of publishing a clip (ADR-118) ────────────────────────
 *
 * The seam `publisher.ts` sends through. Each platform is one channel, registered in `index.ts`; the publisher keeps
 * what is the same for every one (the schedule's window, the claim that sends a clip to an account once, the check
 * that asks a platform once). A channel decides what a delivery's options are for its platform, how a clip goes up,
 * how a publication its platform holds moves on and, where the platform itself holds a clip for a time, how it is
 * taken down before then. A new platform is a new channel and a line in the registry, never a branch here.
 */

/** How a publication stands after it was asked for. `unsettled`: nobody can say whether the platform took the clip. */
export type PublishOutcome = {
  readonly accountId: string;
  readonly status: PublicationStatus;
  readonly key: MessageKey | null;
  readonly unsettled?: true;
};

/**
 * The clip of a run to send: where its engine is, the size the run reported for its file (`clips.json`) and its
 * length in seconds when the run reported one.
 */
export type Clip = {
  readonly door: Door;
  readonly engineRunId: string;
  readonly n: number;
  readonly reportedBytes: number;
  readonly seconds: number | null;
};

/**
 * Cover images the page made (a frame of the clip, a picture the person picked, or the cinematic cover the editor
 * painted, ADR-151): the Reel's, each version's, the Pin's, and the two a platform takes after the send, Instagram's
 * and YouTube's, which wait as kept covers (`kept-covers.ts`).
 */
export type Covers = {
  readonly main: Uint8Array | null;
  readonly versions: readonly (Uint8Array | null)[];
  readonly pinterest: Uint8Array | null;
  readonly instagram?: Uint8Array | null;
  readonly youtube?: Uint8Array | null;
};

/** What one clip is sent with: each platform's own fields, one time for all, the covers, and whether anyone chose it. */
export type Delivery = {
  readonly runId: string;
  readonly when: PublishWhen;
  /**
   * whether the clip goes alone: an automation's timeline sends it, and no person chose this publication. A platform
   * whose rules ask that a person chooses each post refuses one that does (`chosen-by-person.ts`, ADR-156)
   */
  readonly alone: boolean;
  readonly facebook: FacebookOptions | null;
  readonly instagram: InstagramOptions | null;
  readonly youtube: YouTubeOptions | null;
  readonly tiktok: TikTokOptions | null;
  readonly snapchat: SnapchatOptions | null;
  readonly x: XOptions | null;
  readonly pinterest: PinterestOptions | null;
  readonly vimeo: VimeoOptions | null;
  readonly covers: Covers;
  /** a stories run's clip goes out as stories through the story channels (StoryX); none for a clips run */
  readonly stories?: StoryDelivery | null;
};

/**
 * What a settled publication keeps: the platform's id for it, a container's, an A/B test's, its address, and when it
 * went up for one published as it is sent (a Snapchat Story once Snap has taken it, an X post at once).
 */
export type SettledIds = {
  readonly external_id?: string;
  readonly container_id?: string;
  readonly ab_test_id?: string;
  readonly permalink?: string;
  readonly published_at?: string;
};

/** A refusal that may pass: the platform's limit, and when the platform said it may be asked again, if it said (ADR-158). */
export type Passing = { readonly retryAt: number | null };

/** What a refusal says beside its words: that it may pass, and whether it was the platform's own answer (`saidNo`). */
export type Refusal = { readonly passing?: Passing; readonly unanswered: boolean };

/**
 * A claimed publication's row written, and the outcome a page reads for it. A refusal that may pass says so
 * (`passing`): a publication the scheduler holds waits for it once, a person's own send is told at once.
 */
export type Settle = (status: PublicationStatus, key: MessageKey | null, ids?: SettledIds, refusal?: Refusal) => Promise<PublishOutcome>;

/** What a send works with: the organisation, the account and a token it can be used with now, the clip, its row. */
export type SendStep = { readonly orgId: string; readonly account: ReachableAccount; readonly clip: Clip; readonly publicationId: string; readonly settle: Settle };

/**
 * A cover that waits under the publication once it is claimed (`kept-covers.ts`). One the platform can do without is
 * left to the platform's own choice when it cannot be kept, and never stops the clip (ADR-151); one the publication
 * cannot go without fails it there and then, before anything waits for it (a Pin for later, ADR-156).
 */
export type CoverToKeep = { readonly bytes: Uint8Array; readonly needed: boolean };

/** A delivery's options for one platform, ready to be claimed and sent. */
export type Prepared = {
  /** the words the publication keeps */
  readonly words: string;
  /** what was chosen, kept on the row under the platform's own name */
  readonly keep: Readonly<Record<string, unknown>>;
  /** a cover the platform is handed after the request that chose it, kept once the publication is claimed */
  readonly cover?: CoverToKeep | null;
  /** the clip sent now, or, on a platform that holds a clip for a time, held there until `at` */
  readonly send: (step: SendStep, at: number | null) => Promise<PublishOutcome>;
};

/** A container made for a clip on an account, asked about on its own. */
export type ContainerStep = { readonly orgId: string; readonly account: ReachableAccount; readonly containerId: string };

/** What asking about a publication a platform holds works with. */
export type AdvanceStep = { readonly orgId: string; readonly account: ReachableAccount; readonly item: InFlight; readonly now: number };

type Common = {
  /** the delivery's options for this platform, ready to send, or our word for why this clip cannot go (nothing was claimed) */
  readonly prepare: (delivery: Delivery, clip: Clip) => Prepared | MessageKey;
  /** whether a publication the platform holds may be asked about now: some platforms ask to be asked once a minute */
  readonly readyToAsk: (item: InFlight, now: number) => boolean;
  /** where a publication the platform holds stands, asked of the platform and written on its row */
  readonly advance: (step: AdvanceStep) => Promise<void>;
  /**
   * Whether what a container holds is already up: true, false, or our word for why the platform could not be asked.
   * Asked before a clip whose last step may have been sent goes again; only a platform that publishes in a second
   * step has one.
   */
  readonly isUp?: (step: ContainerStep) => Promise<boolean | MessageKey>;
};

/** A platform that holds a clip scheduled for later itself (Facebook): one waiting there is taken down there. */
type HeldByPlatform = Common & {
  readonly holds: 'platform';
  /** a publication the platform holds for later, taken down there; null once it is, otherwise our word for why not */
  readonly takeDown: (account: ReachableAccount, externalId: string) => Promise<MessageKey | null>;
};

/**
 * A platform whose API schedules nothing (Instagram, TikTok), or whose scheduling we do not use (YouTube, ADR-129): the
 * control plane holds the clip and sends it at its time.
 */
type HeldByControlPlane = Common & {
  readonly holds: 'control-plane';
  /** a scheduled publication's kept options, read again as the window's schema reads them; null when they no longer read */
  readonly restore: (kept: unknown, words: string) => Prepared | null;
};

export type PublishingChannel = HeldByPlatform | HeldByControlPlane;
