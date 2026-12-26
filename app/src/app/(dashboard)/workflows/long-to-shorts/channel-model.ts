import type { SourceVideo } from '@/lib/automation/sources';
import { whyNotMade, type NotMadeWhy } from '@/lib/templates/content-repost/not-made';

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
 * What a video offers. One made already shows its run, whatever YouTube says of it now. One YouTube has said nothing
 * about but its length can still be asked for: the server reads the video again at the start.
 */
export function rowStateOf(video: Pick<SourceVideo, 'runId' | 'state' | 'eligibility' | 'seconds'>): ChannelRowState {
  if (video.runId !== null) return { kind: 'made', runId: video.runId };
  const why = video.state === 'removed' ? 'gone' : whyNotMade(video.eligibility, video.seconds);
  return why === null ? { kind: 'ready' } : { kind: 'not', why };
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
