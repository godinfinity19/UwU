import { describe, expect, it } from 'vitest';

import type { SourceVideo } from '@/lib/automation/sources';

import { filterCounts, filterVideos, isNewSince, joinPages, rowStateOf } from './channel-model';

/**
 * The channel's videos tab, its rules: a video published after full automation began watching is new; a video made
 * already shows its run, one YouTube calls a Short, a live stream, not public or still processing says so and offers
 * nothing, one without a length says that and is not counted among the ones to make, one that left the channel is gone,
 * and one YouTube has not described yet can still be made; each filter holds what it names; and a page loaded after
 * another never shows a video twice.
 */

const WATCHED = '2026-11-28T17:00:00.000Z';

const video = (id: string, publishedAt: string, overrides: Partial<SourceVideo> = {}): SourceVideo => ({
  id,
  videoId: 'aaaaaaaaaa1',
  title: `Talk ${id}`,
  publishedAt,
  seconds: 1200,
  eligibility: 'eligible',
  state: 'listed',
  runId: null,
  workedAt: null,
  ...overrides,
});

describe('a new video', () => {
  it('came out at or after the watch began, and none is new while nothing watches the channel', () => {
    expect(isNewSince(video('a', '2026-11-28T18:00:00.000Z'), WATCHED)).toBe(true);
    expect(isNewSince(video('b', WATCHED), WATCHED)).toBe(true);
    expect(isNewSince(video('c', '2026-11-28T16:59:59.999Z'), WATCHED)).toBe(false);
    expect(isNewSince(video('d', '2026-11-29T00:00:00.000Z'), null)).toBe(false);
  });
});

describe('what a video offers', () => {
  it('shows the run made of it, even once YouTube says something else of it now', () => {
    expect(rowStateOf(video('a', WATCHED, { runId: 'run-1' }))).toEqual({ kind: 'made', runId: 'run-1' });
    expect(rowStateOf(video('b', WATCHED, { runId: 'run-2', eligibility: 'not-public' }))).toEqual({ kind: 'made', runId: 'run-2' });
  });

  it('says why it cannot be made, and offers nothing then', () => {
    expect(rowStateOf(video('a', WATCHED, { eligibility: 'short' }))).toEqual({ kind: 'not', why: 'short' });
    expect(rowStateOf(video('b', WATCHED, { eligibility: 'live' }))).toEqual({ kind: 'not', why: 'live' });
    expect(rowStateOf(video('c', WATCHED, { eligibility: 'not-public' }))).toEqual({ kind: 'not', why: 'not-public' });
    expect(rowStateOf(video('d', WATCHED, { eligibility: 'not-ready' }))).toEqual({ kind: 'not', why: 'not-ready' });
    expect(rowStateOf(video('e', WATCHED, { state: 'removed' }))).toEqual({ kind: 'not', why: 'gone' });
  });

  it('can be made when YouTube allows it, or has not described it yet', () => {
    expect(rowStateOf(video('a', WATCHED))).toEqual({ kind: 'ready' });
    expect(rowStateOf(video('b', WATCHED, { eligibility: null }))).toEqual({ kind: 'ready' });
  });

  it('waits for its length where YouTube gives none, instead of being called short or offered', () => {
    for (const seconds of [0, null]) {
      for (const eligibility of ['eligible', 'short', null] as const) {
        expect(rowStateOf(video('a', WATCHED, { eligibility, seconds }))).toEqual({ kind: 'not', why: 'no-length' });
      }
      // a stronger reason is still the one told
      expect(rowStateOf(video('b', WATCHED, { eligibility: 'live', seconds }))).toEqual({ kind: 'not', why: 'live' });
      expect(rowStateOf(video('c', WATCHED, { runId: 'run-1', seconds }))).toEqual({ kind: 'made', runId: 'run-1' });
    }
  });
});

describe('the filters', () => {
  const videos = [
    video('new-ready', '2026-11-29T09:00:00.000Z'),
    video('new-made', '2026-11-28T20:00:00.000Z', { runId: 'run-1' }),
    video('old-ready', '2026-11-20T09:00:00.000Z'),
    video('old-short', '2026-11-19T09:00:00.000Z', { eligibility: 'short' }),
    video('old-no-length', '2026-11-18T09:00:00.000Z', { seconds: 0 }),
  ];

  it('hold what they name, in the list’s order', () => {
    expect(filterVideos(videos, 'all', WATCHED).map((v) => v.id)).toEqual(['new-ready', 'new-made', 'old-ready', 'old-short', 'old-no-length']);
    expect(filterVideos(videos, 'new', WATCHED).map((v) => v.id)).toEqual(['new-ready', 'new-made']);
    expect(filterVideos(videos, 'unmade', WATCHED).map((v) => v.id)).toEqual(['new-ready', 'old-ready']);
  });

  it('count what each holds, and nothing is new while nothing watches the channel', () => {
    expect(filterCounts(videos, WATCHED)).toEqual({ all: 5, new: 2, unmade: 2 });
    expect(filterCounts(videos, null)).toEqual({ all: 5, new: 0, unmade: 2 });
  });
});

describe('a page loaded after another', () => {
  it('joins the list after it, and a video both carry is shown once, where it first was', () => {
    const first = [video('a', '2026-11-29T00:00:00.000Z'), video('b', '2026-11-28T00:00:00.000Z')];
    const next = [video('b', '2026-11-28T00:00:00.000Z'), video('c', '2026-11-27T00:00:00.000Z')];
    expect(joinPages(first, next).map((v) => v.id)).toEqual(['a', 'b', 'c']);
  });
});
