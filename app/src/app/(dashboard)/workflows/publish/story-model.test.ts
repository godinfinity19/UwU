import { describe, expect, it } from 'vitest';

import { toLocalInput, type DraftAccount } from '@/lib/publishing/draft';
import { buildStoryRequests, DEFAULT_GAP, gapMinutesOf, storiesToSend, storyAccountsOf, timelineOf, type StoryDraft, type StoryWhen } from './story-model';

const PAGE = '11111111-1111-4111-8111-111111111111';
const INSTAGRAM = '22222222-2222-4222-8222-222222222222';
const CHANNEL = '33333333-3333-4333-8333-333333333333';
const RUN = '99999999-9999-4999-8999-999999999999';
/** Friday 27 November 2026, 14:03:27 UTC: a moment between two minutes. */
const NOW = Date.UTC(2026, 10, 27, 14, 3, 27);
const MINUTE = 60_000;

const account = (id: string, platform: DraftAccount['platform'], rest: Partial<DraftAccount> = {}): DraftAccount => ({ id, platform, name: platform, blocked: null, pairedWith: null, ...rest });
const ACCOUNTS = [account(PAGE, 'facebook'), account(INSTAGRAM, 'instagram', { pairedWith: PAGE }), account(CHANNEL, 'youtube')];

const hours = (h: string, m = '0'): StoryWhen['gap'] => ({ mode: 'time', hours: h, minutes: m });
const now = (gap: StoryWhen['gap'] = DEFAULT_GAP): StoryWhen => ({ start: { mode: 'now' }, gap });
/** A start at an instant, typed as the person's own clock shows it, whatever this machine's clock is. */
const from = (atMs: number, gap: StoryWhen['gap'] = DEFAULT_GAP): StoryWhen => ({ start: { mode: 'schedule', local: toLocalInput(atMs) }, gap });

describe('where a story can go (StoryX, ADR-141)', () => {
  it('offers the Facebook and Instagram accounts alone: no other platform publishes a story', () => {
    expect(storyAccountsOf(ACCOUNTS, 30).map((one) => one.id)).toEqual([PAGE, INSTAGRAM]);
  });

  it('lets a Reel’s length rule go: a story has its own', () => {
    expect(storyAccountsOf([account(PAGE, 'facebook', { blocked: 'pub.err.length' })], 30)[0]?.blocked).toBeNull();
  });

  it('holds an account for a story outside three to sixty seconds, or of a length nobody knows, and says why', () => {
    for (const seconds of [3, 30, 60]) expect(storyAccountsOf(ACCOUNTS, seconds)[0]?.blocked).toBeNull();
    for (const seconds of [2.9, 60.5, null]) expect(storyAccountsOf(ACCOUNTS, seconds)[0]?.blocked).toBe('pub.err.storyLength');
  });
});

describe('which of a run’s stories go out together', () => {
  it('sends the stories a story can be, in their order, and leaves out the rest by number', () => {
    const stories = [
      { n: 3, seconds: 30 },
      { n: 1, seconds: 28.4 },
      { n: 2, seconds: null },
      { n: 4, seconds: 75 },
    ];
    expect(storiesToSend(stories)).toEqual({ going: [1, 3], left: [2, 4] });
  });
});

describe('the gap between two stories, as the person types it', () => {
  it('is an hour unless changed (ADR-141 #5)', () => {
    expect(gapMinutesOf(DEFAULT_GAP)).toBe(60);
  });

  it('reads hours and minutes, an empty field as none, and Arabic digits as typed on an Arabic keyboard', () => {
    expect(gapMinutesOf(hours('2', '30'))).toBe(150);
    expect(gapMinutesOf(hours('', '45'))).toBe(45);
    expect(gapMinutesOf(hours('١', '١٥'))).toBe(75);
  });

  it('reads a number of days picked from the list (ADR-139 #1)', () => {
    expect(gapMinutesOf({ mode: 'days', days: 3 })).toBe(3 * 24 * 60);
  });

  it('reads nothing it cannot: minutes past 59, a fraction, a sign, a letter', () => {
    for (const gap of [hours('1', '60'), hours('1.5'), hours('-1'), hours('2h')]) expect(gapMinutesOf(gap)).toBeNull();
  });
});

describe('when each story goes out', () => {
  it('sends a story alone now when it is the only one', () => {
    expect(timelineOf([4], now(), NOW)).toEqual({ ok: true, slots: [{ n: 4, when: { mode: 'now' }, atMs: NOW }] });
  });

  it('sends the first now and each after it a gap later, on a whole minute', () => {
    const timed = timelineOf([1, 2, 3], now(), NOW);
    expect(timed).toEqual({
      ok: true,
      slots: [
        { n: 1, when: { mode: 'now' }, atMs: NOW },
        { n: 2, when: { mode: 'schedule', at: '2026-11-27T15:04:00.000Z' }, atMs: Date.UTC(2026, 10, 27, 15, 4) },
        { n: 3, when: { mode: 'schedule', at: '2026-11-27T16:04:00.000Z' }, atMs: Date.UTC(2026, 10, 27, 16, 4) },
      ],
    });
  });

  it('starts at the time chosen, and keeps the stories’ own numbers', () => {
    const start = Date.UTC(2026, 10, 27, 18, 30);
    const timed = timelineOf([2, 5], from(start, hours('1', '30')), NOW);
    expect(timed).toEqual({
      ok: true,
      slots: [
        { n: 2, when: { mode: 'schedule', at: '2026-11-27T18:30:00.000Z' }, atMs: start },
        { n: 5, when: { mode: 'schedule', at: '2026-11-27T20:00:00.000Z' }, atMs: Date.UTC(2026, 10, 27, 20, 0) },
      ],
    });
  });

  it('keeps fifteen minutes between two stories, so each is up before the next leaves', () => {
    expect(timelineOf([1, 2], now(hours('0', '10')), NOW)).toEqual({ ok: false, key: 'pub.story.gapShort', params: { n: 15 } });
    expect(timelineOf([1, 2], now(hours('0', '15')), NOW)).toMatchObject({ ok: true });
    // one story has no gap to keep
    expect(timelineOf([1], now(hours('0', '5')), NOW)).toMatchObject({ ok: true });
  });

  it('says so when the gap cannot be read', () => {
    expect(timelineOf([1, 2], now(hours('1', '75')), NOW)).toEqual({ ok: false, key: 'pub.story.gapInvalid' });
  });

  it('refuses a first time outside the window with the window’s own words', () => {
    expect(timelineOf([1, 2], from(NOW + 5 * MINUTE), NOW)).toEqual({ ok: false, key: 'pub.when.tooSoon' });
  });

  it('refuses a timeline whose last story would go out past the window’s 29 days', () => {
    const start = NOW + 28 * 24 * 60 * MINUTE;
    expect(timelineOf([1, 2, 3], from(start, { mode: 'days', days: 1 }), NOW)).toEqual({ ok: false, key: 'pub.story.tooFar' });
  });
});

describe('the requests a window of stories sends', () => {
  const draft = (rest: Partial<StoryDraft> = {}): StoryDraft => ({ chosen: [PAGE, INSTAGRAM], facebook: { aiLabel: true }, instagram: { aiLabel: false }, ...rest });
  const context = (rest: Partial<Parameters<typeof buildStoryRequests>[2]> = {}) => ({ runId: RUN, stories: [1, 2], accounts: ACCOUNTS, nowMs: NOW, ...rest });

  it('sends each story to every account turned on, as a story, and nothing a clip is sent with', () => {
    const built = buildStoryRequests(draft(), now(), context());
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.requests.map(({ n }) => n)).toEqual([1, 2]);
    expect(built.requests[0]?.request).toEqual({
      runId: RUN,
      clip: 1,
      accountIds: [PAGE, INSTAGRAM],
      when: { mode: 'now' },
      facebook: null,
      instagram: null,
      youtube: null,
      tiktok: null,
      snapchat: null,
      x: null,
      pinterest: null,
      vimeo: null,
      stories: { facebook: { aiLabel: true }, instagram: { aiLabel: false } },
    });
    expect(built.requests[1]?.request).toMatchObject({ clip: 2, when: { mode: 'schedule', at: '2026-11-27T15:04:00.000Z' } });
  });

  it('sends no story choices for a platform turned off', () => {
    const built = buildStoryRequests(draft({ chosen: [INSTAGRAM] }), now(), context());
    expect(built.ok && built.requests[0]?.request.stories).toEqual({ facebook: null, instagram: { aiLabel: false } });
  });

  it('turns on no account that takes no story, nor one held, and says so when none is left', () => {
    const accounts = [account(PAGE, 'facebook', { blocked: 'pub.err.storyLength' }), ...ACCOUNTS.slice(1)];
    expect(buildStoryRequests(draft({ chosen: [PAGE, CHANNEL] }), now(), context({ accounts }))).toEqual({ ok: false, key: 'pub.window.none' });
  });

  it('sends nothing when the timeline cannot hold', () => {
    expect(buildStoryRequests(draft(), now(hours('0', '5')), context())).toEqual({ ok: false, key: 'pub.story.gapShort', params: { n: 15 } });
  });
});
