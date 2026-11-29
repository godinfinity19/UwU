import type { SourceVideo } from '@/lib/automation/sources';
import type { Eligibility } from '@/lib/youtube/uploads';

/**
 * ── The channel's videos tab, its rules (the owner's critique of 2026-11-29) ──
 *
 * What the tab shows of each video, kept apart from how it is drawn so it can be held by tests: whether it came out
 * after full automation began watching its channel (new), what it offers (the clips made of it, a way to make them, or
 * why it cannot be made), which videos each filter holds, and how a page loaded after another joins the list without
 * showing a video twice.
 */

export type ChannelFilter = 'all' | 'new' | 'unmade';
export const CHANNEL_FILTERS: readonly ChannelFilter[] = ['all', 'new', 'unmade'];

/** Why a video cannot be made: what YouTube says of it, or that it left the channel. */
export type NotMadeWhy = Exclude<Eligibility, 'eligible'>;

/** What a video offers: the run made of it, a way to make one, or why it cannot be made. */
export type ChannelRowState =
  | { readonly kind: 'made'; readonly runId: string }
  | { readonly kind: 'ready' }
  | { readonly kind: 'not'; readonly why: NotMadeWhy };

/** Whether a video came out after full automation began watching its channel. */
export function isNewSince(video: Pick<SourceVideo, 'publishedAt'>, watchedSince: string | null): boolean {
  return watchedSince !== null && Date.parse(video.publishedAt) >= Date.parse(watchedSince);
}

/**
 * What a video offers. One made already shows its run, whatever YouTube says of it now. One YouTube has not described
 * yet (its facts could not be read) can still be asked for: the server and the media service read the video again.
 */
export function rowStateOf(video: Pick<SourceVideo, 'runId' | 'state' | 'eligibility'>): ChannelRowState {
  if (video.runId !== null) return { kind: 'made', runId: video.runId };
  if (video.state === 'removed') return { kind: 'not', why: 'gone' };
  if (video.eligibility === null || video.eligibility === 'eligible') return { kind: 'ready' };
  return { kind: 'not', why: video.eligibility };
}

function holds(filter: ChannelFilter, video: SourceVideo, watchedSince: string | null): boolean {
  if (filter === 'new') return isNewSince(video, watchedSince);
  if (filter === 'unmade') return rowStateOf(video).kind === 'ready';
  return true;
}

/** The videos a filter holds, in the list's order. */
export function filterVideos(videos: readonly SourceVideo[], filter: ChannelFilter, watchedSince: string | null): SourceVideo[] {
  return videos.filter((video) => holds(filter, video, watchedSince));
}

/** How many of the loaded videos each filter holds. */
export function filterCounts(videos: readonly SourceVideo[], watchedSince: string | null): Record<ChannelFilter, number> {
  const counts: Record<ChannelFilter, number> = { all: 0, new: 0, unmade: 0 };
  for (const video of videos) for (const filter of CHANNEL_FILTERS) if (holds(filter, video, watchedSince)) counts[filter] += 1;
  return counts;
}

/** A page loaded after another, joined to it: a video both carry (two loads at once) is shown once, where it first was. */
export function joinPages(before: readonly SourceVideo[], page: readonly SourceVideo[]): SourceVideo[] {
  const seen = new Set(before.map((video) => video.id));
  return [...before, ...page.filter((video) => !seen.has(video.id))];
}

/** A video's public address, as the link field takes it. */
export const watchLink = (videoId: string): string => `https://www.youtube.com/watch?v=${videoId}`;
