import type { MessageKey } from '@/lib/messages';

import type { NotMadeWhy } from './not-made';
import type { ClipsQuality } from './quality';
import type { RunFormat, StoryStyle } from './stories';

/**
 * ── Finding the video a file is, and starting on it ─────────────────────────
 *
 * The shapes the search, the start and the page all speak: what the page reads of the file the owner brought, the
 * video it was found to be, a search that goes on a request at a time, and what a start is asked. Types and the
 * words of a refusal only: client-safe, and free of zod. The rule that decides is `lib/youtube/match.ts`.
 */

/** What the page reads of a file before anything is sent: `durationMs` is null when the browser cannot read a length. */
export type FileFacts = { readonly name: string; readonly sizeBytes: number; readonly durationMs: number | null };

/** A video of a connected account, as a page shows it. */
export type FoundVideo = { readonly videoId: string; readonly accountId: string; readonly title: string; readonly picture: string | null };

/** A video named by its link or on the channel's list: the person's own word for which one, before any file is brought. */
export type ChosenVideo = FoundVideo & { readonly seconds: number | null };

/** A video whose file is Google's to hand over, picked from the channel's list or named by a link (ADR-215, ADR-253): the start goes by its row. */
export type PickedVideo = ChosenVideo & { readonly rowId: string };

/** The video a person named, whichever way: with its row where Google may hand its file over, and to wait for its file where not. */
export type NamedVideo = ChosenVideo | PickedVideo;

/** Why the video a link names is not taken: another channel made it, YouTube shows none, or it cannot be made. */
export type LinkRefusal = 'not-yours' | 'not-found' | NotMadeWhy;

/** Whose video a pasted link names, as YouTube says it. */
export type LinkAnswer = { readonly state: 'yours'; readonly video: NamedVideo } | { readonly state: 'refused'; readonly why: LinkRefusal };

/** Why no video was taken: none fits, only a length does, or more than one. */
export type FindRefusal = 'none' | 'length' | 'many';

/**
 * Where a search stands between two requests: the channel being read, the page of its list, and what earlier pages
 * found that did not settle it (the Studio matches, and whether any video was as long).
 */
export type FindCursor = {
  readonly channel: number;
  readonly after: string | null;
  readonly studio: readonly FoundVideo[];
  readonly length: boolean;
};

export type FindAnswer =
  | { readonly state: 'found'; readonly video: FoundVideo }
  /** `busy`: another request is reading that channel's list, so wait before asking again */
  | { readonly state: 'more'; readonly cursor: FindCursor; readonly busy?: true }
  | { readonly state: 'refused'; readonly why: FindRefusal };

/** A video of a connected channel as an archive is matched with it: what its file measures, and the run it has. */
export type ChannelVideo = FoundVideo & { readonly sizeBytes: number | null; readonly durationMs: number | null; readonly runId: string | null };

/** Where a walk of the connected channels stands between two requests. */
export type WalkCursor = Pick<FindCursor, 'channel' | 'after'>;

/** One step of a walk: `cursor` is null once every channel is read, and `busy` as a search's. */
export type WalkAnswer = { readonly videos: readonly ChannelVideo[]; readonly cursor: WalkCursor | null; readonly busy?: true };

/** Which video a run is started on: the one the file was found to be, or the sample. */
export type StartVideo =
  | { readonly from: 'file'; readonly videoId: string; readonly accountId: string; readonly file: FileFacts }
  | { readonly from: 'sample' };

/**
 * What a start is told beside its video: the choices of the Customise window, the accounts the clips are meant for, and
 * the person's word to start it though a run of the video still waits or works.
 */
export type VideoChoices = {
  readonly quality: ClipsQuality;
  readonly count: number;
  readonly seconds?: number;
  readonly format?: RunFormat;
  readonly style?: StoryStyle;
  readonly destinations: readonly string[];
  readonly evenIfRunning?: boolean;
};

/** The sentence a person reads for each refusal. */
export const REFUSAL_WORDS = {
  none: 'lts.refuse.none',
  length: 'lts.refuse.length',
  many: 'lts.refuse.many',
} satisfies Record<FindRefusal, MessageKey>;

/** The sentence a person reads when the video a link names is not taken. */
export const LINK_WORDS = {
  'not-yours': 'lts.link.notYours',
  'not-found': 'lts.link.notFound',
  'not-public': 'lts.link.notPublic',
  'not-ready': 'lts.link.notReady',
  'no-length': 'lts.link.noLength',
  short: 'lts.link.short',
  live: 'lts.link.live',
  gone: 'lts.link.gone',
} satisfies Record<LinkRefusal, MessageKey>;
