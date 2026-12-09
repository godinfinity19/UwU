import { describe, expect, it } from 'vitest';

import { publishRequestSchema, youtubeOptionsSchema } from './schema';

const facebook = {
  title: 'A title',
  description: 'Words',
  hashtags: ['#Cairo', 'shorts'],
  countries: ['EG', 'SA'],
  minAge: 18,
  aiLabel: false,
  draft: false,
  cover: true,
  abTest: { goal: 'REELS_PLAYS', minutes: 60, versions: [{ title: 'B', description: 'Other words' }] },
};

const instagram = {
  caption: 'Words @friend',
  hashtags: ['reels'],
  shareToFeed: true,
  collaborators: ['@studio'],
  peopleTags: ['someone.else'],
  coverAtMs: 2500,
  audioName: 'Original sound',
  trial: 'manual',
  aiLabel: true,
};

const request = {
  runId: '00000000-0000-4000-8000-000000000001',
  clip: 2,
  accountIds: ['00000000-0000-4000-8000-000000000002'],
  when: { mode: 'schedule', at: '2026-11-18T09:30:00.000+02:00' },
  facebook,
  instagram,
};

describe('what the publish window sends, as the server reads it', () => {
  it('takes a whole request, hashtags and account names without their marks', () => {
    const parsed = publishRequestSchema.safeParse(request);
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.facebook?.hashtags).toEqual(['Cairo', 'shorts']);
    expect(parsed.data.instagram?.collaborators).toEqual(['studio']);
  });

  it('takes a request for one platform alone, published now', () => {
    expect(publishRequestSchema.safeParse({ ...request, when: { mode: 'now' }, instagram: null }).success).toBe(true);
  });

  it.each([
    ['a country that is not one', { ...request, facebook: { ...facebook, countries: ['XX'] } }],
    ['an age Facebook does not keep a Reel from', { ...request, facebook: { ...facebook, minAge: 16 } }],
    ['an A/B test of five versions', { ...request, facebook: { ...facebook, abTest: { ...facebook.abTest, versions: Array(4).fill({ title: '', description: '' }) } } }],
    ['an A/B test shorter than thirty minutes', { ...request, facebook: { ...facebook, abTest: { ...facebook.abTest, minutes: 20 } } }],
    ['four collaborators', { ...request, instagram: { ...instagram, collaborators: ['a', 'b', 'c', 'd'] } }],
    ['an account name with a space', { ...request, instagram: { ...instagram, peopleTags: ['two names'] } }],
    ['more than thirty hashtags in all', { ...request, instagram: { ...instagram, caption: Array.from({ length: 30 }, (_, i) => `#t${i}`).join(' ') } }],
    ['words longer than 2,200 once the hashtags are added', { ...request, facebook: { ...facebook, description: 'x'.repeat(2195) } }],
    ['a time that is not one', { ...request, when: { mode: 'schedule', at: 'tomorrow' } }],
    ['no account', { ...request, accountIds: [] }],
    ['a clip numbered nought', { ...request, clip: 0 }],
  ])('refuses %s', (_name, input) => {
    expect(publishRequestSchema.safeParse(input).success).toBe(false);
  });
});

describe('a TikTok post or draft, as the server reads it (ADR-118, ADR-126)', () => {
  // as a page loaded before drafts existed sends it, and as a publication kept before then holds it
  const tiktokBefore = {
    caption: 'Fresh bread',
    hashtags: ['bakery'],
    privacy: 'PUBLIC_TO_EVERYONE',
    allowComments: false,
    allowDuet: false,
    allowStitch: false,
    coverAtMs: null,
    brandContent: false,
    brandOrganic: false,
    aiLabel: false,
  };
  const withTikTok = (tiktok: Record<string, unknown>) => ({ ...request, facebook: null, instagram: null, tiktok });

  it('reads a post sent before drafts existed as a post, not a draft', () => {
    const parsed = publishRequestSchema.safeParse(withTikTok(tiktokBefore));
    expect(parsed.success && parsed.data.tiktok?.draft).toBe(false);
  });

  it('takes a draft for the creator’s inbox with no visibility: the creator chooses it in TikTok', () => {
    const parsed = publishRequestSchema.safeParse(withTikTok({ ...tiktokBefore, draft: true, privacy: null }));
    expect(parsed.success && parsed.data.tiktok).toMatchObject({ draft: true, privacy: null });
  });

  it('refuses a post with no visibility: TikTok gives the choice no default', () => {
    expect(publishRequestSchema.safeParse(withTikTok({ ...tiktokBefore, draft: false, privacy: null })).success).toBe(false);
  });
});

describe('a YouTube video’s choices (ADR-153)', () => {
  // what a page loaded before ADR-153 sends, and what a video held for later was kept with
  const before = { title: 'New in the shop', description: 'Fresh bread', tags: ['bakery'], privacy: 'public', madeForKids: false, syntheticMedia: false };

  it('reads choices kept before the new fields as YouTube’s own upload starts: no category, standard licence, subscribers told', () => {
    expect(youtubeOptionsSchema.parse(before)).toMatchObject({ hashtags: [], category: null, license: 'youtube', paidPromotion: false, notifySubscribers: true });
  });

  it('takes a category id, a licence, a paid promotion and a quiet upload, and cleans hashtags as the window does', () => {
    const parsed = youtubeOptionsSchema.parse({ ...before, hashtags: ['#Cairo'], category: '27', license: 'creativeCommon', paidPromotion: true, notifySubscribers: false });
    expect(parsed).toMatchObject({ hashtags: ['Cairo'], category: '27', license: 'creativeCommon', paidPromotion: true, notifySubscribers: false });
  });

  it('refuses a category that is not YouTube’s digits, and a licence YouTube does not have', () => {
    expect(youtubeOptionsSchema.safeParse({ ...before, category: '22&part=x' }).success).toBe(false);
    expect(youtubeOptionsSchema.safeParse({ ...before, license: 'publicDomain' }).success).toBe(false);
  });

  it('counts the hashtags inside the description’s 5,000 bytes, and refuses words past 60 hashtags, where YouTube ignores them all', () => {
    expect(youtubeOptionsSchema.safeParse({ ...before, description: 'ب'.repeat(2495), hashtags: ['Cairo', 'Giza'] }).success).toBe(false);
    const sixtyOne = Array.from({ length: 61 }, (_, i) => `#t${i}`).join(' ');
    expect(youtubeOptionsSchema.safeParse({ ...before, description: sixtyOne }).success).toBe(false);
  });
});

describe('a YouTube video’s words in other languages (ADR-155)', () => {
  const video = { title: 'جديد في المحل', description: 'خبز طازج', tags: [], privacy: 'public', madeForKids: false, syntheticMedia: false };
  const english = { language: 'en', title: 'New in the shop', description: 'Fresh bread' };

  it('reads choices kept before other languages as a video in one language, its language unsaid', () => {
    expect(youtubeOptionsSchema.parse(video)).toMatchObject({ language: null, translations: [] });
  });

  it('takes the language of the words and each other language, its title trimmed like the video’s own', () => {
    const parsed = youtubeOptionsSchema.parse({ ...video, language: 'ar', translations: [{ ...english, title: '  New in the shop ' }, { language: 'es-419', title: 'Nuevo', description: '' }] });
    expect(parsed).toMatchObject({ language: 'ar', translations: [english, { language: 'es-419', title: 'Nuevo', description: '' }] });
  });

  it('refuses another language while nobody said which language the title is in: YouTube would refuse the upload', () => {
    expect(youtubeOptionsSchema.safeParse({ ...video, translations: [english] }).success).toBe(false);
    expect(youtubeOptionsSchema.safeParse({ ...video, language: 'ar' }).success).toBe(true);
  });

  it('refuses a language written twice, whatever its case, and the title’s own language among the others', () => {
    expect(youtubeOptionsSchema.safeParse({ ...video, language: 'ar', translations: [english, { ...english, language: 'EN' }] }).success).toBe(false);
    expect(youtubeOptionsSchema.safeParse({ ...video, language: 'en', translations: [english] }).success).toBe(false);
  });

  it('holds each language to the title’s and the description’s own rules', () => {
    const one = (translation: Record<string, unknown>) => youtubeOptionsSchema.safeParse({ ...video, language: 'ar', translations: [{ ...english, ...translation }] }).success;
    expect(one({ language: 'en"},"x":{"' })).toBe(false);
    expect(one({ title: '   ' })).toBe(false);
    expect(one({ title: 'a'.repeat(101) })).toBe(false);
    expect(one({ title: 'New <b>bread</b>' })).toBe(false);
    expect(one({ description: 'Fresh > stale' })).toBe(false);
    expect(one({ description: 'é'.repeat(2501) })).toBe(false);
    expect(one({ description: 'é'.repeat(2500) })).toBe(true);
  });

  it('counts the video’s hashtags inside each language’s 5,000 bytes, since they are sent after its words too', () => {
    const roomy = { ...english, description: 'a'.repeat(4990) };
    expect(youtubeOptionsSchema.safeParse({ ...video, language: 'ar', translations: [roomy] }).success).toBe(true);
    expect(youtubeOptionsSchema.safeParse({ ...video, language: 'ar', hashtags: ['Cairo', 'Giza'], translations: [roomy] }).success).toBe(false);
  });

  it('refuses more languages than the window offers', () => {
    const many = Array.from({ length: 21 }, (_, i) => ({ language: `a${String.fromCharCode(97 + i)}`, title: 'T', description: '' }));
    expect(youtubeOptionsSchema.safeParse({ ...video, language: 'en', translations: many }).success).toBe(false);
    expect(youtubeOptionsSchema.safeParse({ ...video, language: 'en', translations: many.slice(0, 20) }).success).toBe(true);
  });
});
