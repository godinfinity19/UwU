import { describe, expect, it } from 'vitest';

import { judgeOwnership, type OwnedVideo } from './ownership';

/**
 * Whose video it is, as YouTube itself answers (ADR-173, plan section 5.3): a video becomes a run's source only when
 * it is on the channel the person connected and YouTube returned its owner-only file details. Every refusal is named,
 * and only a video that passes all of them gives an owner record.
 */

const CHANNEL = 'UC' + 'a'.repeat(22);
const OTHER_CHANNEL = 'UC' + 'b'.repeat(22);

const video = (overrides: Partial<OwnedVideo> = {}): OwnedVideo => ({
  videoId: 'dQw4w9WgXcQ',
  channelId: CHANNEL,
  channelTitle: 'The shop',
  title: 'Episode 12: the shop',
  live: 'none',
  privacy: 'public',
  publishedAt: '2026-12-01T10:00:00.000Z',
  file: { name: 'episode-12.mp4', sizeBytes: 734_003_200, durationMs: 1_812_345 },
  contentDurationMs: 1_812_000,
  ...overrides,
});

/** A video whose owner details hold exactly these two measurements. */
const measuring = (sizeBytes: number | null, durationMs: number | null, contentDurationMs: number | null = null): OwnedVideo =>
  video({ file: { name: 'a.mp4', sizeBytes, durationMs }, contentDurationMs });

describe('judgeOwnership', () => {
  it('gives the owner record for a video on the connected channel whose file details YouTube returned', () => {
    expect(judgeOwnership(CHANNEL, video())).toEqual({
      ok: true,
      record: {
        videoId: 'dQw4w9WgXcQ',
        channelId: CHANNEL,
        fileName: 'episode-12.mp4',
        fileSizeBytes: 734_003_200,
        durationMs: 1_812_345,
        durationSource: 'fileDetails',
        publishedAt: '2026-12-01T10:00:00.000Z',
        privacyStatus: 'public',
      },
    });
  });

  it('takes the file’s own length over the listed whole seconds, however far apart they are', () => {
    const verdict = judgeOwnership(CHANNEL, measuring(10, 1_812_345, 1_900_000));
    expect(verdict.ok && verdict.record).toMatchObject({ durationMs: 1_812_345, durationSource: 'fileDetails' });
  });

  it('falls back to the listed length when the file’s own is missing or zero', () => {
    for (const durationMs of [null, 0]) {
      const verdict = judgeOwnership(CHANNEL, measuring(10, durationMs, 1_812_000));
      expect(verdict.ok && verdict.record).toMatchObject({ fileSizeBytes: 10, durationMs: 1_812_000, durationSource: 'contentDetails' });
    }
  });

  it('keeps a size with no length at all, and says no source', () => {
    const verdict = judgeOwnership(CHANNEL, measuring(10, null));
    expect(verdict.ok && verdict.record).toMatchObject({ fileSizeBytes: 10, durationMs: null, durationSource: null });
  });

  it('keeps a length with a size of zero as a length with no size', () => {
    const own = judgeOwnership(CHANNEL, measuring(0, 200_000));
    const listed = judgeOwnership(CHANNEL, measuring(0, null, 201_000));
    expect(own.ok && own.record).toMatchObject({ fileSizeBytes: null, durationMs: 200_000, durationSource: 'fileDetails' });
    expect(listed.ok && listed.record).toMatchObject({ fileSizeBytes: null, durationMs: 201_000, durationSource: 'contentDetails' });
  });

  it('takes only a positive whole number that JSON carries exactly as a measurement', () => {
    for (const none of [null, 0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) {
      expect(judgeOwnership(CHANNEL, measuring(none, null)), `size ${none}`).toEqual({ ok: false, refusal: 'owner-unconfirmed' });
      expect(judgeOwnership(CHANNEL, measuring(null, none)), `file length ${none}`).toEqual({ ok: false, refusal: 'owner-unconfirmed' });
      expect(judgeOwnership(CHANNEL, measuring(null, null, none)), `listed length ${none}`).toEqual({ ok: false, refusal: 'owner-unconfirmed' });
    }
  });

  it('never takes the listed length for proof of ownership: no file details, no record', () => {
    expect(judgeOwnership(CHANNEL, video({ file: null, contentDurationMs: 1_812_000 }))).toEqual({ ok: false, refusal: 'owner-unconfirmed' });
  });

  it('keeps the order of refusals: the channel first, then the owner’s details, then the broadcast', () => {
    const unmeasured = video({ file: null, live: 'live' });
    expect(judgeOwnership(null, unmeasured)).toEqual({ ok: false, refusal: 'no-channel' });
    expect(judgeOwnership(OTHER_CHANNEL, unmeasured)).toEqual({ ok: false, refusal: 'not-on-channel' });
    expect(judgeOwnership(CHANNEL, unmeasured)).toEqual({ ok: false, refusal: 'owner-unconfirmed' });
    expect(judgeOwnership(CHANNEL, { ...measuring(0, 0), live: 'upcoming' })).toEqual({ ok: false, refusal: 'owner-unconfirmed' });
  });

  it('refuses when no channel is connected, whatever the video', () => {
    expect(judgeOwnership(null, video())).toEqual({ ok: false, refusal: 'no-channel' });
    expect(judgeOwnership(null, null)).toEqual({ ok: false, refusal: 'no-channel' });
  });

  it('refuses a video YouTube did not return, or one on another channel', () => {
    expect(judgeOwnership(CHANNEL, null)).toEqual({ ok: false, refusal: 'not-on-channel' });
    expect(judgeOwnership(CHANNEL, video({ channelId: OTHER_CHANNEL }))).toEqual({ ok: false, refusal: 'not-on-channel' });
  });

  it('refuses when YouTube did not return the owner-only file details', () => {
    expect(judgeOwnership(CHANNEL, video({ file: null }))).toEqual({ ok: false, refusal: 'owner-unconfirmed' });
  });

  it('refuses file details that hold neither a size nor a length, since no received file could be matched to them', () => {
    expect(judgeOwnership(CHANNEL, measuring(null, null))).toEqual({
      ok: false,
      refusal: 'owner-unconfirmed',
    });
  });

  it('keeps file details with only a size or only a length', () => {
    const sized = judgeOwnership(CHANNEL, measuring(10, null));
    const timed = judgeOwnership(CHANNEL, measuring(null, 200_000));
    expect(sized.ok && sized.record).toMatchObject({ fileSizeBytes: 10, durationMs: null });
    expect(timed.ok && timed.record).toMatchObject({ fileSizeBytes: null, durationMs: 200_000 });
  });

  it('refuses a broadcast on air or announced, and a state YouTube adds later', () => {
    for (const live of ['live', 'upcoming', 'other'] as const) {
      expect(judgeOwnership(CHANNEL, video({ live }))).toEqual({ ok: false, refusal: 'live' });
    }
  });

  it('takes the owner’s private or unlisted video: the file comes from its owner', () => {
    for (const privacy of ['private', 'unlisted'] as const) {
      const verdict = judgeOwnership(CHANNEL, video({ privacy }));
      expect(verdict.ok && verdict.record.privacyStatus).toBe(privacy);
    }
  });
});
