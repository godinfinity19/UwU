import { describe, expect, it } from 'vitest';

import {
  AB_DURATIONS,
  addTag,
  buildRequest,
  defaultFacebook,
  defaultInstagram,
  facebookCount,
  instagramCounts,
  splitTyped,
  toLocalInput,
  type Draft,
  type DraftAccount,
} from './draft';

/**
 * The publish window's model (ADR-117), pure: what a person typed becomes the request the server reads with its
 * own schema. Each promise here is one the window makes before anything is sent: hashtags and account names are
 * cleaned the way the server cleans them, counters count what the platform will count, only the accounts turned
 * on are sent, a platform's fields go only to that platform, and a time is the person's own clock sent as an
 * instant inside the window both platforms keep.
 */

const RUN = '77777777-7777-4777-8777-777777777777';
const PAGE: DraftAccount = { id: 'a0000000-0000-4000-8000-000000000001', platform: 'facebook', name: 'Corner Shop', blocked: false };
const INSTAGRAM: DraftAccount = { id: 'a0000000-0000-4000-8000-000000000002', platform: 'instagram', name: '@cornershop', blocked: false };
const NOW = Date.UTC(2026, 10, 20, 12, 0);

/** A time as a `datetime-local` field holds it: the person's own clock, to the minute, built here by hand. */
function asTyped(ms: number): string {
  const at = new Date(ms);
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}T${two(at.getHours())}:${two(at.getMinutes())}`;
}

const draft = (overrides: Partial<Draft> = {}): Draft => ({
  chosen: [PAGE.id, INSTAGRAM.id],
  when: { mode: 'now' },
  facebook: { ...defaultFacebook(), description: 'New in the shop' },
  instagram: { ...defaultInstagram(), caption: 'New in the shop' },
  ...overrides,
});

const build = (value: Draft, accounts: readonly DraftAccount[] = [PAGE, INSTAGRAM], hasCover = false) =>
  buildRequest(value, { runId: RUN, clip: 2, accounts, nowMs: NOW, hasCover });

describe('addTag', () => {
  it('adds a hashtag as typed, without its mark, once, whatever its case', () => {
    expect(addTag(['sale'], '#Cairo', 'hashtag', 30)).toEqual({ list: ['sale', 'Cairo'], refused: null });
    expect(addTag(['sale'], ' مصر ', 'hashtag', 30)).toEqual({ list: ['sale', 'مصر'], refused: null });
    expect(addTag(['Sale'], '#sale', 'hashtag', 30)).toEqual({ list: ['Sale'], refused: 'duplicate' });
  });

  it('refuses what is not a hashtag or an account name, and anything past the limit', () => {
    expect(addTag([], 'two words', 'hashtag', 30)).toEqual({ list: [], refused: 'invalid' });
    expect(addTag([], '@not-a-name!', 'handle', 3)).toEqual({ list: [], refused: 'invalid' });
    expect(addTag(['a', 'b', 'c'], '@d', 'handle', 3)).toEqual({ list: ['a', 'b', 'c'], refused: 'full' });
    expect(addTag([], '@partner.shop', 'handle', 3)).toEqual({ list: ['partner.shop'], refused: null });
  });
});

describe('splitTyped', () => {
  it('splits pasted words at commas, spaces and lines, and drops the empty ones', () => {
    expect(splitTyped('#sale, #new\n#cairo  ')).toEqual(['#sale', '#new', '#cairo']);
    expect(splitTyped('   ')).toEqual([]);
  });
});

describe('the counters', () => {
  it('counts a Facebook description with the hashtags it will carry', () => {
    expect(facebookCount({ ...defaultFacebook(), description: 'Hello', hashtags: ['sale', 'new'] })).toBe('Hello\n\n#sale #new'.length);
  });

  it('counts an Instagram caption’s characters, hashtags and mentions as Instagram does', () => {
    const counts = instagramCounts({ ...defaultInstagram(), caption: 'Hi @studio and #sale, mail a@b.c', hashtags: ['new', 'sale'] });
    expect(counts).toEqual({ characters: 'Hi @studio and #sale, mail a@b.c\n\n#new'.length, hashtags: 2, mentions: 1 });
  });
});

describe('buildRequest', () => {
  it('sends the accounts turned on, each platform’s fields only when one of its accounts is on', () => {
    const both = build(draft());
    expect(both).toMatchObject({ ok: true, request: { runId: RUN, clip: 2, accountIds: [PAGE.id, INSTAGRAM.id], when: { mode: 'now' } } });
    expect(both.ok && both.request.facebook?.description).toBe('New in the shop');
    expect(both.ok && both.request.instagram?.caption).toBe('New in the shop');

    const pageOnly = build(draft({ chosen: [PAGE.id] }));
    expect(pageOnly.ok && pageOnly.request.instagram).toBeNull();
    expect(pageOnly.ok && pageOnly.request.facebook).not.toBeNull();
  });

  it('never sends a Facebook account the clip is too long for, nor an account it does not know', () => {
    const result = build(draft({ chosen: [PAGE.id, INSTAGRAM.id, 'a0000000-0000-4000-8000-000000000009'] }), [{ ...PAGE, blocked: true }, INSTAGRAM]);
    expect(result).toMatchObject({ ok: true, request: { accountIds: [INSTAGRAM.id], facebook: null } });
  });

  it('refuses a request with no account turned on', () => {
    expect(build(draft({ chosen: [] }))).toEqual({ ok: false, key: 'pub.window.none' });
  });

  it('reads a scheduled time in the person’s own clock and sends it as an instant', () => {
    const at = NOW + 2 * 3600_000;
    const result = build(draft({ when: { mode: 'schedule', local: asTyped(at) } }));
    expect(result.ok && result.request.when).toEqual({ mode: 'schedule', at: new Date(at).toISOString() });
    expect(toLocalInput(at)).toBe(asTyped(at));
  });

  it('refuses a time sooner than ten minutes, further than twenty-nine days, or no time at all', () => {
    expect(build(draft({ when: { mode: 'schedule', local: asTyped(NOW + 5 * 60_000) } }))).toEqual({ ok: false, key: 'pub.when.tooSoon' });
    expect(build(draft({ when: { mode: 'schedule', local: asTyped(NOW + 30 * 86_400_000) } }))).toEqual({ ok: false, key: 'pub.when.tooFar' });
    expect(build(draft({ when: { mode: 'schedule', local: '' } }))).toEqual({ ok: false, key: 'pub.err.when' });
  });

  it('refuses details past what a platform takes, and names the platform', () => {
    const long = 'x'.repeat(2195);
    expect(build(draft({ facebook: { ...defaultFacebook(), description: long, hashtags: ['sale'] } }))).toEqual({
      ok: false,
      key: 'pub.window.overLimit',
      params: { platform: 'Facebook' },
    });
    const tags = Array.from({ length: 31 }, (_, i) => `#t${i}`).join(' ');
    expect(build(draft({ instagram: { ...defaultInstagram(), caption: tags } }))).toEqual({
      ok: false,
      key: 'pub.window.overLimit',
      params: { platform: 'Instagram' },
    });
  });

  it('says a cover comes with the request only when the page made one', () => {
    const withCover = build(draft(), [PAGE, INSTAGRAM], true);
    expect(withCover.ok && withCover.request.facebook?.cover).toBe(true);
    const without = build(draft());
    expect(without.ok && without.request.facebook?.cover).toBe(false);
  });

  it('sends an A/B test’s versions with its goal and length, and refuses one with no other version or more than three', () => {
    const test = { goal: 'REELS_PLAYS' as const, minutes: AB_DURATIONS[2]?.minutes ?? 0, versions: [{ title: 'B', description: 'Second words' }] };
    const result = build(draft({ facebook: { ...defaultFacebook(), description: 'First words', abTest: test } }));
    expect(result.ok && result.request.facebook?.abTest).toEqual({ goal: 'REELS_PLAYS', minutes: 180, versions: [{ title: 'B', description: 'Second words' }] });

    const none = build(draft({ facebook: { ...defaultFacebook(), abTest: { ...test, versions: [] } } }));
    expect(none).toEqual({ ok: false, key: 'pub.window.overLimit', params: { platform: 'Facebook' } });
    const versions = Array.from({ length: 4 }, (_, i) => ({ title: `V${i}`, description: 'Other words' }));
    const four = build(draft({ facebook: { ...defaultFacebook(), abTest: { ...test, versions } } }));
    expect(four.ok).toBe(false);
  });

  it('keeps A/B lengths Meta takes, from thirty minutes to a week', () => {
    expect(AB_DURATIONS.map((duration) => duration.minutes)).toEqual([30, 60, 180, 360, 720, 1440, 4320, 10080]);
  });
});
