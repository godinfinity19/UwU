import { describe, expect, it } from 'vitest';

import { publishRequestSchema } from './schema';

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
