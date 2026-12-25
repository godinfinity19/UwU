import { describe, expect, it } from 'vitest';

import { FACEBOOK, VIMEO_PRIVACY, type VimeoPrivacy } from '@/lib/publishing/options/limits';

import {
  AB_DURATIONS,
  addTag,
  defaultFacebook,
  defaultInstagram,
  defaultPinterest,
  defaultSnapchat,
  defaultTikTok,
  defaultVimeo,
  defaultX,
  defaultYouTube,
  finishedInApp,
  splitTyped,
} from './draft';
import {
  buildRequest,
  facebookAsSent,
  facebookCount,
  facebookFits,
  instagramCounts,
  toLocalInput,
  youtubeCounts,
  type Draft,
  type DraftAccount,
} from '@/lib/publishing/draft';

/**
 * The publish window's model (ADR-117, ADR-118, ADR-119), pure: what a person typed becomes the request the server
 * reads with its own schema. Each promise here is one the window makes before anything is sent: hashtags, tags and
 * account names are cleaned the way the server cleans them, counters count what the platform will count, only the
 * accounts turned on are sent, a platform's fields go only to that platform, a time is the person's own clock sent as
 * an instant inside the window every platform keeps, a YouTube video has a title and is public when scheduled, a
 * TikTok post goes only with a visibility the person chose and a disclosure that says what it discloses, a TikTok
 * draft goes with the file alone, and a Snapchat Story carries no words.
 */

const RUN = '77777777-7777-4777-8777-777777777777';
const PAGE: DraftAccount = { id: 'a0000000-0000-4000-8000-000000000001', platform: 'facebook', name: 'Corner Shop', blocked: null };
const INSTAGRAM: DraftAccount = { id: 'a0000000-0000-4000-8000-000000000002', platform: 'instagram', name: '@cornershop', blocked: null };
const CHANNEL: DraftAccount = { id: 'a0000000-0000-4000-8000-000000000003', platform: 'youtube', name: 'Corner Shop', blocked: null };
const CREATOR: DraftAccount = { id: 'a0000000-0000-4000-8000-000000000004', platform: 'tiktok', name: 'Corner Shop', blocked: null };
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
  youtube: { ...defaultYouTube(), title: 'New in the shop' },
  tiktok: { ...defaultTikTok(), caption: 'New in the shop', privacy: 'PUBLIC_TO_EVERYONE' },
  snapchat: { ...defaultSnapchat('en'), description: 'New in the shop' },
  x: { ...defaultX(), text: 'New in the shop' },
  pinterest: { ...defaultPinterest(), title: 'New in the shop' },
  vimeo: { ...defaultVimeo(), name: 'New in the shop' },
  ...overrides,
});

const build = (
  value: Draft,
  accounts: readonly DraftAccount[] = [PAGE, INSTAGRAM],
  hasCover = false,
  hasPinterestCover = true,
  vimeoViews: readonly VimeoPrivacy[] = VIMEO_PRIVACY,
  pageVideo = false,
) => buildRequest(value, { runId: RUN, clip: 2, accounts, nowMs: NOW, hasCover, hasPinterestCover, vimeoViews, pageVideo });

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

  it('keeps a YouTube tag’s spaces, refuses a comma or a bracket, and stops at the 500 characters YouTube counts', () => {
    expect(addTag([], '  street   food ', 'youtube', 30)).toEqual({ list: ['street food'], refused: null });
    expect(addTag([], 'a<b', 'youtube', 30)).toEqual({ list: [], refused: 'invalid' });
    // 4 tags of 100 characters, 3 commas between: 403, and a fifth of 100 with its comma passes 500
    const long = ['a', 'b', 'c', 'd'].map((letter) => letter.repeat(100));
    expect(addTag(long, 'e'.repeat(100), 'youtube', 30).refused).toBe('full');
    expect(addTag(long, 'e'.repeat(90), 'youtube', 30).refused).toBeNull();
  });
});

describe('splitTyped', () => {
  it('splits pasted words at commas, spaces and lines, and drops the empty ones', () => {
    expect(splitTyped('#sale, #new\n#cairo  ')).toEqual(['#sale', '#new', '#cairo']);
    expect(splitTyped('   ')).toEqual([]);
  });

  it('splits YouTube tags only at commas and lines, since a tag may hold spaces', () => {
    expect(splitTyped('street food, cairo nights\nbakery', 'youtube')).toEqual(['street food', 'cairo nights', 'bakery']);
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

  it('counts a YouTube description in bytes, an Arabic letter as two, and its tags as YouTube does', () => {
    expect(youtubeCounts({ ...defaultYouTube(), description: 'مصر ok', tags: ['street food', 'cairo'] })).toEqual({ descriptionBytes: 9, hashtags: 0, tagsChars: 13 + 1 + 5 });
  });

  it('counts a YouTube description with the hashtags added to it, as it is sent (ADR-153)', () => {
    // "مصر ok" is 9 bytes; "\n\n#cairo" adds 8 more
    expect(youtubeCounts({ ...defaultYouTube(), description: 'مصر ok', hashtags: ['cairo'] })).toEqual({ descriptionBytes: 17, hashtags: 1, tagsChars: 0 });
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
    const result = build(draft({ chosen: [PAGE.id, INSTAGRAM.id, 'a0000000-0000-4000-8000-000000000009'] }), [{ ...PAGE, blocked: 'pub.err.length' }, INSTAGRAM]);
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

  it('sends a clip that goes to the Page as a video without the Reel’s own choices, as its panel shows them (PRD-37)', () => {
    const reelChoices = { aiLabel: true, draft: true, abTest: { goal: 'REELS_PLAYS' as const, minutes: 60, versions: [{ title: 'B', description: '' }] } };
    const value = draft({ facebook: { ...defaultFacebook(), title: 'Long', ...reelChoices } });
    const asVideo = build(value, [PAGE], false, true, VIMEO_PRIVACY, true);
    expect(asVideo.ok && asVideo.request.facebook).toMatchObject({ title: 'Long', aiLabel: false, draft: false, abTest: null });
    const asReel = build(value, [PAGE]);
    expect(asReel.ok && asReel.request.facebook).toMatchObject(reelChoices);
  });

  it('judges a Page video by what it sends: a version past the limits stops a Reel, never a Page video, which sends no test (PRD-37)', () => {
    const versions = [{ title: 'x'.repeat(FACEBOOK.titleMax + 1), description: '' }];
    const testing = { ...defaultFacebook(), abTest: { goal: 'REELS_PLAYS' as const, minutes: 60, versions } };
    expect(facebookFits(facebookAsSent(testing, false))).toBe(false);
    expect(facebookFits(facebookAsSent(testing, true))).toBe(true);
    expect(facebookAsSent(testing, false)).toBe(testing);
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

describe('buildRequest for YouTube', () => {
  const all = [PAGE, INSTAGRAM, CHANNEL, CREATOR];

  it('sends a YouTube video only with a title, trimmed, and never with a < or >', () => {
    expect(build(draft({ chosen: [CHANNEL.id], youtube: { ...defaultYouTube(), title: '   ' } }), all)).toEqual({ ok: false, key: 'pub.window.youtubeTitle' });
    expect(build(draft({ chosen: [CHANNEL.id], youtube: { ...defaultYouTube(), title: 'Fresh', description: 'a <b> c' } }), all)).toEqual({
      ok: false,
      key: 'pub.window.youtubeBrackets',
    });
    const sent = build(draft({ chosen: [CHANNEL.id], youtube: { ...defaultYouTube(), title: '  Fresh bread  ' } }), all);
    expect(sent.ok && sent.request.youtube?.title).toBe('Fresh bread');
    expect(sent.ok && sent.request.facebook).toBeNull();
  });

  it('sends a video for later with the visibility that was chosen, since it goes up at its time as it was chosen (BUG-38)', () => {
    const at = NOW + 2 * 3600_000;
    const result = build(draft({ chosen: [CHANNEL.id], when: { mode: 'schedule', local: asTyped(at) }, youtube: { ...defaultYouTube(), title: 'Fresh', privacy: 'unlisted' } }), all);
    expect(result.ok && result.request.youtube?.privacy).toBe('unlisted');
    const now = build(draft({ chosen: [CHANNEL.id], youtube: { ...defaultYouTube(), title: 'Fresh', privacy: 'unlisted' } }), all);
    expect(now.ok && now.request.youtube?.privacy).toBe('unlisted');
  });

  describe('with its words in other languages (ADR-155)', () => {
    const french = { language: 'fr', title: 'Pain frais', description: 'Tous les matins' };
    const video = (overrides: Partial<Draft['youtube']> = {}): Draft => draft({ chosen: [CHANNEL.id], youtube: { ...defaultYouTube(), title: 'Fresh', ...overrides } });

    it('asks which language the title is written in before another language goes with it, as YouTube does', () => {
      expect(build(video({ translations: [french] }), all)).toEqual({ ok: false, key: 'pub.window.youtubeLanguage' });
      const sent = build(video({ language: 'en', translations: [french] }), all);
      expect(sent.ok && sent.request.youtube?.translations).toEqual([french]);
    });

    it('sends each language only with a title, trimmed as the video’s own is', () => {
      expect(build(video({ language: 'en', translations: [{ ...french, title: '  ' }] }), all)).toEqual({ ok: false, key: 'pub.window.youtubeTranslationTitle' });
      const sent = build(video({ language: 'en', translations: [{ ...french, title: '  Pain frais ' }] }), all);
      expect(sent.ok && sent.request.youtube?.translations).toEqual([french]);
    });

    it('keeps each language once: not twice among the others, and never the title’s own again', () => {
      const twice = { ok: false, key: 'pub.window.youtubeLanguageTwice' };
      expect(build(video({ language: 'en', translations: [french, { ...french, language: 'FR' }] }), all)).toEqual(twice);
      expect(build(video({ language: 'fr', translations: [french] }), all)).toEqual(twice);
    });

    it('holds each language to the video’s own limits, its description counted with the hashtags sent after it', () => {
      const over = { ok: false, key: 'pub.window.overLimit', params: { platform: 'YouTube' } };
      const inFrench = (overrides: Partial<typeof french>, more: Partial<Draft['youtube']> = {}) => build(video({ language: 'en', translations: [{ ...french, ...overrides }], ...more }), all);
      expect(inFrench({ description: 'a <b> c' })).toEqual({ ok: false, key: 'pub.window.youtubeBrackets' });
      expect(inFrench({ title: 'a'.repeat(101) })).toEqual(over);
      // 4,995 bytes fit by themselves; two line breaks and "#pain" after them make 5,002
      expect(inFrench({ description: 'a'.repeat(4995) }).ok).toBe(true);
      expect(inFrench({ description: 'a'.repeat(4995) }, { hashtags: ['pain'] })).toEqual(over);
      const codes = ['ar', 'de', 'es', 'fr', 'hi', 'id', 'it', 'ja', 'ko', 'ms', 'nl', 'pl', 'pt', 'ru', 'sv', 'th', 'tr', 'uk', 'ur', 'vi', 'zh'];
      expect(build(video({ language: 'en', translations: codes.map((language) => ({ ...french, language })) }), all)).toEqual(over);
    });
  });
});

describe('buildRequest for TikTok', () => {
  const all = [PAGE, INSTAGRAM, CHANNEL, CREATOR];
  const tiktok = (overrides: Partial<Draft['tiktok']> = {}): Draft['tiktok'] => ({ ...defaultTikTok(), caption: 'Fresh', privacy: 'PUBLIC_TO_EVERYONE', ...overrides });

  it('sends nothing until the person has chosen who can watch: TikTok gives the choice no default', () => {
    expect(defaultTikTok().privacy).toBeNull();
    expect(build(draft({ chosen: [CREATOR.id], tiktok: tiktok({ privacy: null }) }), all)).toEqual({ ok: false, key: 'pub.window.tiktokPrivacy' });
  });

  it('starts with every interaction off, as TikTok asks', () => {
    expect(defaultTikTok()).toMatchObject({ allowComments: false, allowDuet: false, allowStitch: false, disclose: false });
  });

  it('refuses a disclosure that says nothing, and branded content seen by its creator alone', () => {
    expect(build(draft({ chosen: [CREATOR.id], tiktok: tiktok({ disclose: true }) }), all)).toEqual({ ok: false, key: 'pub.window.tiktokDisclose' });
    expect(build(draft({ chosen: [CREATOR.id], tiktok: tiktok({ disclose: true, brandContent: true, privacy: 'SELF_ONLY' }) }), all)).toEqual({
      ok: false,
      key: 'pub.window.tiktokBrandPrivate',
    });
  });

  it('sends what the disclosure says only while it is on', () => {
    const off = build(draft({ chosen: [CREATOR.id], tiktok: tiktok({ disclose: false, brandContent: true, brandOrganic: true }) }), all);
    expect(off.ok && off.request.tiktok).toMatchObject({ brandContent: false, brandOrganic: false, privacy: 'PUBLIC_TO_EVERYONE', draft: false });
    const on = build(draft({ chosen: [CREATOR.id], tiktok: tiktok({ disclose: true, brandOrganic: true }) }), all);
    expect(on.ok && on.request.tiktok).toMatchObject({ brandContent: false, brandOrganic: true });
    expect(on.ok && on.request.tiktok && 'disclose' in on.request.tiktok).toBe(false);
  });

  it('starts as a post, not a draft', () => {
    expect(defaultTikTok().draft).toBe(false);
  });

  it('sends a draft for the creator’s inbox with the file alone, whatever was typed for a post before', () => {
    const typed = tiktok({ draft: true, privacy: null, caption: 'Typed for a post', hashtags: ['sale'], allowComments: true, disclose: true, coverAtMs: 2500, aiLabel: true });
    const sent = build(draft({ chosen: [CREATOR.id], tiktok: typed }), all);
    expect(sent.ok && sent.request.tiktok).toEqual({
      caption: '',
      hashtags: [],
      privacy: null,
      allowComments: false,
      allowDuet: false,
      allowStitch: false,
      coverAtMs: null,
      brandContent: false,
      brandOrganic: false,
      aiLabel: false,
      draft: true,
    });
  });

  it('names TikTok as finished in its own app only while its post is a draft', () => {
    expect(finishedInApp({ tiktok: tiktok({ draft: true }) })).toEqual(['tiktok']);
    expect(finishedInApp({ tiktok: tiktok() })).toEqual([]);
  });
});

describe('buildRequest for Snapchat', () => {
  const PROFILE: DraftAccount = { id: 'a0000000-0000-4000-8000-000000000005', platform: 'snapchat', name: 'Corner Shop', blocked: null };
  const all = [PAGE, INSTAGRAM, PROFILE];
  const snap = (overrides: Partial<Draft['snapchat']> = {}): Draft['snapchat'] => ({ ...defaultSnapchat('en'), description: 'Fresh bread', ...overrides });

  it('starts as a Spotlight in the person’s own language, with no link', () => {
    expect(defaultSnapchat('en')).toMatchObject({ kind: 'spotlight', locale: 'en_US', link: '', storyDays: 1 });
    expect(defaultSnapchat('ar').locale).toBe('ar_AE');
  });

  it('refuses a link that is not a full web address, and sends one that is', () => {
    expect(build(draft({ chosen: [PROFILE.id], snapchat: snap({ link: 'shop.example.com' }) }), all)).toEqual({ ok: false, key: 'pub.window.snapchatLink' });
    const linked = build(draft({ chosen: [PROFILE.id], snapchat: snap({ link: 'https://shop.example.com/bread' }) }), all);
    expect(linked.ok && linked.request.snapchat?.link).toBe('https://shop.example.com/bread');
  });

  it('holds a Spotlight to 160 characters with its hashtags, and sends a Story without words', () => {
    const long = 'a'.repeat(155);
    expect(build(draft({ chosen: [PROFILE.id], snapchat: snap({ description: long, hashtags: ['bakery'] }) }), all)).toEqual({
      ok: false,
      key: 'pub.window.overLimit',
      params: { platform: 'Snapchat' },
    });
    const story = build(draft({ chosen: [PROFILE.id], snapchat: snap({ kind: 'story', description: long, hashtags: ['bakery'], storyDays: 7 }) }), all);
    expect(story.ok && story.request.snapchat).toMatchObject({ kind: 'story', description: '', hashtags: [], storyDays: 7 });
  });

  it('sends Snapchat’s options only when a Snapchat profile is turned on', () => {
    const pageOnly = build(draft({ chosen: [PAGE.id] }), all);
    expect(pageOnly.ok && pageOnly.request.snapchat).toBeNull();
  });
});

describe('buildRequest for X', () => {
  const ACCOUNT: DraftAccount = { id: 'a0000000-0000-4000-8000-000000000006', platform: 'x', name: '@cornershop', blocked: null };
  const all = [PAGE, INSTAGRAM, ACCOUNT];

  it('starts as a post anyone may reply to, with neither disclosure', () => {
    expect(defaultX()).toEqual({ text: '', hashtags: [], replySettings: 'everyone', aiLabel: false, partnership: false });
  });

  it('weighs a link as 23 and holds the post to 280 as X weighs it, its hashtags included', () => {
    const longLink = `https://shop.example.com/${'a'.repeat(300)}`;
    const linked = build(draft({ chosen: [ACCOUNT.id], x: { ...defaultX(), text: `New in ${longLink}` } }), all);
    expect(linked.ok && linked.request.x?.text).toContain(longLink);
    const over = build(draft({ chosen: [ACCOUNT.id], x: { ...defaultX(), text: 'a'.repeat(272), hashtags: ['bakery'] } }), all);
    expect(over).toEqual({ ok: false, key: 'pub.window.overLimit', params: { platform: 'X' } });
  });

  it('sends X’s options only when an X account is turned on', () => {
    const pageOnly = build(draft({ chosen: [PAGE.id] }), all);
    expect(pageOnly.ok && pageOnly.request.x).toBeNull();
    const posted = build(draft({ chosen: [ACCOUNT.id], x: { ...defaultX(), text: 'Fresh', replySettings: 'following', partnership: true } }), all);
    expect(posted.ok && posted.request.x).toMatchObject({ replySettings: 'following', partnership: true });
  });
});

describe('buildRequest for Pinterest', () => {
  const PIN: DraftAccount = { id: 'a0000000-0000-4000-8000-000000000007', platform: 'pinterest', name: 'Corner Shop', blocked: null };
  const OTHER: DraftAccount = { id: 'a0000000-0000-4000-8000-000000000008', platform: 'pinterest', name: 'Corner Shop Alexandria', blocked: null };
  const all = [PAGE, INSTAGRAM, PIN, OTHER];
  const pins = (boards: Record<string, string>) => ({ ...defaultPinterest(), title: 'Fresh', boards });

  it('asks for a board for every Pinterest account turned on', () => {
    expect(build(draft({ chosen: [PIN.id, OTHER.id], pinterest: pins({ [PIN.id]: '1' }) }), all)).toEqual({ ok: false, key: 'pub.window.pinterestBoard' });
  });

  it('sends a Pin now or for later (ADR-156), and only with a cover', () => {
    const later = { mode: 'schedule' as const, local: asTyped(NOW + 60 * 60_000) };
    const held = build(draft({ chosen: [PIN.id], when: later, pinterest: pins({ [PIN.id]: '1' }) }), all);
    expect(held.ok && held.request.when).toEqual({ mode: 'schedule', at: new Date(NOW + 60 * 60_000).toISOString() });
    expect(build(draft({ chosen: [PIN.id], pinterest: pins({ [PIN.id]: '1' }) }), all, false, false)).toEqual({ ok: false, key: 'pub.window.pinterestCover' });
    expect(build(draft({ chosen: [PIN.id], when: later, pinterest: pins({ [PIN.id]: '1' }) }), all, false, false)).toEqual({ ok: false, key: 'pub.window.pinterestCover' });
  });

  it('sends only the boards of the Pinterest accounts turned on', () => {
    const sent = build(draft({ chosen: [PIN.id], pinterest: pins({ [PIN.id]: '1', [OTHER.id]: '2' }) }), all);
    expect(sent.ok && sent.request.pinterest?.boards).toEqual({ [PIN.id]: '1' });
    const pageOnly = build(draft({ chosen: [PAGE.id] }), all);
    expect(pageOnly.ok && pageOnly.request.pinterest).toBeNull();
  });
});

describe('buildRequest for Vimeo (ADR-136)', () => {
  const VIDEO: DraftAccount = { id: 'a0000000-0000-4000-8000-000000000009', platform: 'vimeo', name: 'Corner Shop', blocked: null };
  const all = [PAGE, INSTAGRAM, VIDEO];
  const overLimit = { ok: false, key: 'pub.window.overLimit', params: { platform: 'Vimeo' } };

  it('starts as a public video anyone may comment on, under no licence, with Vimeo’s own cover', () => {
    expect(defaultVimeo()).toEqual({ name: '', description: '', view: 'anybody', comments: 'anybody', license: null, coverAtMs: null });
  });

  it('asks for a title, and holds the title to 128 characters and the description to 5,000', () => {
    expect(build(draft({ chosen: [VIDEO.id], vimeo: { ...defaultVimeo(), name: '   ' } }), all)).toEqual({ ok: false, key: 'pub.window.vimeoTitle' });
    expect(build(draft({ chosen: [VIDEO.id], vimeo: { ...defaultVimeo(), name: 'a'.repeat(129) } }), all)).toEqual(overLimit);
    expect(build(draft({ chosen: [VIDEO.id], vimeo: { ...defaultVimeo(), name: 'Fresh', description: 'a'.repeat(5001) } }), all)).toEqual(overLimit);
  });

  it('sends Vimeo’s options, the title trimmed, only when a Vimeo account is turned on', () => {
    const sent = build(draft({ chosen: [VIDEO.id], vimeo: { ...defaultVimeo(), name: '  Fresh  ', view: 'unlisted', license: 'by-sa', coverAtMs: 4200 } }), all);
    expect(sent.ok && sent.request.vimeo).toEqual({ name: 'Fresh', description: '', view: 'unlisted', comments: 'anybody', license: 'by-sa', coverAtMs: 4200 });
    const pageOnly = build(draft({ chosen: [PAGE.id] }), all);
    expect(pageOnly.ok && pageOnly.request.vimeo).toBeNull();
  });

  it('refuses an unlisted video when a Vimeo account turned on is on a free plan', () => {
    const unlisted = draft({ chosen: [VIDEO.id], vimeo: { ...defaultVimeo(), name: 'Fresh', view: 'unlisted' } });
    expect(build(unlisted, all, false, true, ['anybody', 'nobody'])).toEqual({ ok: false, key: 'pub.err.vimeoUnlisted' });
    expect(build(unlisted, all).ok).toBe(true);
  });

  it('sends a video for later with what was chosen, for the control plane to upload at its time', () => {
    const later = { mode: 'schedule' as const, local: asTyped(NOW + 60 * 60_000) };
    const sent = build(draft({ chosen: [VIDEO.id], when: later, vimeo: { ...defaultVimeo(), name: 'Fresh', view: 'nobody' } }), all);
    expect(sent.ok && sent.request.when.mode).toBe('schedule');
    expect(sent.ok && sent.request.vimeo?.view).toBe('nobody');
  });
});
