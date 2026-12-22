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
  live: 'none',
  privacy: 'public',
  publishedAt: '2026-12-01T10:00:00.000Z',
  file: { name: 'episode-12.mp4', sizeBytes: 734_003_200, durationMs: 1_812_345 },
  ...overrides,
});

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
        publishedAt: '2026-12-01T10:00:00.000Z',
        privacyStatus: 'public',
      },
    });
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
    expect(judgeOwnership(CHANNEL, video({ file: { name: 'a.mp4', sizeBytes: null, durationMs: null } }))).toEqual({
      ok: false,
      refusal: 'owner-unconfirmed',
    });
  });

  it('keeps file details with only a size or only a length', () => {
    const sized = judgeOwnership(CHANNEL, video({ file: { name: 'a.mp4', sizeBytes: 10, durationMs: null } }));
    const timed = judgeOwnership(CHANNEL, video({ file: { name: 'a.mp4', sizeBytes: null, durationMs: 200_000 } }));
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
