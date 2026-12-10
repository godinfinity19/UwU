import { describe, expect, it } from 'vitest';

import {
  facebookOptionsSchema,
  instagramOptionsSchema,
  pinterestOptionsSchema,
  snapchatOptionsSchema,
  tiktokOptionsSchema,
  vimeoOptionsSchema,
  xOptionsSchema,
  youtubeOptionsSchema,
} from '@/lib/publishing/options/schema';
import { xWeight, withHashtags } from '@/lib/publishing/options/compose';
import type { PublishingPlatform } from '@/types/db';

import { withWords, type OptionsOf } from './apply';
import { fit, type Fit } from './guard';
import { DESCRIPTION_WORDS, WRITING } from './platforms';
import type { WrittenWords } from './words';

const SAID = 'النهارده هنتكلم عن اللي خانك وإزاي تقوم تاني';

function fitted(result: Fit): WrittenWords {
  if (!result.ok) throw new Error(`held: ${result.holding}`);
  return result.words;
}

function holding(result: Fit): string | null {
  return result.ok ? null : result.holding;
}

describe('fit: what a model wrote, made fit for its platform', () => {
  it('makes a title one line, with no link, no brackets and no quotes around it', () => {
    const words = fitted(fit('youtube', { title: '  «إزاي تقوم\nتاني <b>بعد</b> الوجع» https://x.test/a ', text: 'وصف', tags: [] }, SAID));
    expect(words.title).toBe('إزاي تقوم تاني bبعد/b الوجع');
    expect(words.title).not.toMatch(/[<>]|https?:/);
  });

  it('holds a title longer than the platform takes, and says by how much', () => {
    const result = fit('youtube', { title: 'ك'.repeat(101), text: 'وصف', tags: [] }, SAID);
    expect(holding(result)).toBe('tooLong');
    expect(result.ok ? '' : result.fix).toContain('101');
  });

  it('never cuts a title to make it fit', () => {
    const result = fit('vimeo', { title: 'word '.repeat(40), text: 'a description' }, SAID);
    expect(holding(result)).toBe('tooLong');
  });

  it('holds words with no title where the platform has one, and words with no body', () => {
    expect(holding(fit('youtube', { title: ' ', text: 'وصف' }, SAID))).toBe('empty');
    expect(holding(fit('instagram', { text: '   ' }, SAID))).toBe('empty');
  });

  it('keeps YouTube search tags as phrases, each once, and within the 500 characters YouTube counts', () => {
    const many = Array.from({ length: 12 }, (_, i) => `a search phrase that is quite long number ${i} for the test of limits`);
    const words = fitted(fit('youtube', { title: 'عنوان', text: 'وصف', tags: ['Self Growth', 'self growth', 'a,b', ...many] }, SAID));
    expect(words.tags[0]).toBe('Self Growth');
    expect(words.tags).not.toContain('self growth');
    expect(words.tags).not.toContain('a,b');
    expect(words.tags.length).toBeLessThanOrEqual(WRITING.youtube.tags.aim + 2);
  });

  it('keeps the first three hashtags of a YouTube description and drops the rest', () => {
    const words = fitted(fit('youtube', { title: 'عنوان', text: 'وصف المقطع\n#a #b #c #d #e', tags: [] }, SAID));
    expect(words.text.match(/#\w+/g)).toEqual(['#a', '#b', '#c']);
  });

  it('moves hashtags written into a caption to its list, each once, and drops an @ name', () => {
    const words = fitted(fit('instagram', { text: 'أول سطر @someone\n#حب #Love', tags: ['love', '#تعافي'] }, SAID));
    expect(words.text).toBe('أول سطر');
    expect(words.tags).toEqual(['love', 'تعافي', 'حب']);
  });

  it('drops hashtags, the last first, before it refuses a body that is too long with them', () => {
    const body = 'م'.repeat(150);
    const words = fitted(fit('snapchat', { text: body, tags: ['one', 'two', 'three'] }, SAID));
    expect(withHashtags(words.text, words.tags).length).toBeLessThanOrEqual(160);
    expect(words.tags.length).toBeLessThan(3);
    expect(holding(fit('snapchat', { text: 'م'.repeat(161), tags: [] }, SAID))).toBe('tooLong');
  });

  it('weighs an X post as X does', () => {
    const words = fitted(fit('x', { text: 'ب'.repeat(270), tags: ['تعافي', 'حب'] }, SAID));
    expect(xWeight(withHashtags(words.text, words.tags))).toBeLessThanOrEqual(280);
    expect(holding(fit('x', { text: 'ب'.repeat(281), tags: [] }, SAID))).toBe('tooLong');
  });

  it('writes no hashtag at all on a platform that takes none', () => {
    const words = fitted(fit('vimeo', { title: 'A title', text: 'What it holds #tag', tags: ['x'] }, SAID));
    expect(words.tags).toEqual([]);
    expect(words.text).toBe('What it holds');
  });

  it('cuts alt words at a word, since they only describe', () => {
    const words = fitted(fit('pinterest', { title: 'Title', text: 'Body', tags: [], alt: 'word '.repeat(200) }, SAID));
    expect(words.alt?.length).toBeLessThanOrEqual(500);
    expect(words.alt?.endsWith('word')).toBe(true);
  });

  it('holds words that carry a word never published, with nothing to ask the editor to fix', () => {
    const result = fit('tiktok', { text: 'this is bullshit', tags: [] }, SAID);
    expect(holding(result)).toBe('banned');
    expect(result.ok ? 'x' : result.fix).toBeNull();
  });

  it('drops a tag that is a word never published, and keeps the words', () => {
    const words = fitted(fit('tiktok', { text: 'كلام جميل', tags: ['حب', 'fuck'] }, SAID));
    expect(words.tags).toEqual(['حب']);
  });

  it('lets a charged word through only when the clip says it', () => {
    expect(fit('tiktok', { text: 'خانك أقرب الناس', tags: [] }, SAID).ok).toBe(true);
    expect(holding(fit('tiktok', { text: 'خانك أقرب الناس', tags: [] }, 'كلام عن الشغل والفلوس'))).toBe('unsaid');
  });

  it('holds a description of more than three words on every platform, and says how many it has', () => {
    for (const platform of Object.keys(WRITING) as PublishingPlatform[]) {
      const result = fit(platform, { title: 'عنوان', text: 'إزاي تقوم تاني بعد الوجع', tags: [] }, SAID);
      expect(holding(result)).toBe('tooLong');
      expect(result.ok ? '' : result.fix).toContain('5 words');
      expect(fit(platform, { title: 'عنوان', text: 'إزاي تقوم تاني', tags: [] }, SAID).ok).toBe(true);
    }
    expect(DESCRIPTION_WORDS).toBe(3);
  });

  it('counts no hashtag among a description\'s three words', () => {
    expect(fitted(fit('instagram', { text: 'إزاي تقوم تاني #تعافي #حب', tags: [] }, SAID)).text).toBe('إزاي تقوم تاني');
    expect(fitted(fit('youtube', { title: 'عنوان', text: 'إزاي تقوم تاني #تعافي #حب', tags: [] }, SAID)).text).toBe('إزاي تقوم تاني #تعافي #حب');
  });

  it('takes anything a model may send in place of words', () => {
    expect(holding(fit('instagram', { text: 42, tags: 'nope' }, SAID))).toBe('empty');
    expect(fitted(fit('instagram', { text: 'سطر', tags: [1, null, 'ok'] }, SAID)).tags).toEqual(['ok']);
  });
});

describe('what fits here is what the server takes', () => {
  const DEFAULTS: OptionsOf = {
    facebook: { title: '', description: '', hashtags: [], countries: [], minAge: null, aiLabel: false, draft: false, cover: false, abTest: null },
    instagram: { caption: '', hashtags: [], shareToFeed: true, collaborators: [], peopleTags: [], coverAtMs: null, audioName: '', trial: 'off', aiLabel: false },
    youtube: {
      title: '',
      description: '',
      tags: [],
      privacy: 'public',
      madeForKids: false,
      syntheticMedia: false,
      hashtags: [],
      category: null,
      license: 'youtube',
      paidPromotion: false,
      notifySubscribers: true,
      language: null,
      translations: [],
    },
    tiktok: {
      caption: '',
      hashtags: [],
      privacy: 'SELF_ONLY',
      allowComments: false,
      allowDuet: false,
      allowStitch: false,
      coverAtMs: null,
      brandContent: false,
      brandOrganic: false,
      aiLabel: false,
      draft: false,
    },
    snapchat: { kind: 'spotlight', description: '', hashtags: [], locale: 'ar_AE', storyDays: 1, link: '' },
    x: { text: '', hashtags: [], replySettings: 'everyone', aiLabel: false, partnership: false },
    pinterest: { title: '', description: '', hashtags: [], link: '', altText: '', aiModified: false, boards: {} },
    vimeo: { name: '', description: '', view: 'anybody', comments: 'anybody', license: null, coverAtMs: null },
  };
  const SCHEMAS = {
    facebook: facebookOptionsSchema,
    instagram: instagramOptionsSchema,
    youtube: youtubeOptionsSchema,
    tiktok: tiktokOptionsSchema,
    snapchat: snapchatOptionsSchema,
    x: xOptionsSchema,
    pinterest: pinterestOptionsSchema,
    vimeo: vimeoOptionsSchema,
  } as const;

  /** the longest words the room lets through for a platform: at every limit at once */
  function atTheLimit(platform: PublishingPlatform): WrittenWords {
    const rules = WRITING[platform];
    // an Arabic letter is two bytes for YouTube and one unit everywhere else
    const letter = 'م';
    const perLetter = rules.text.measure === 'utf8' ? 2 : 1;
    const tags = rules.tags.kind === 'none' ? [] : Array.from({ length: 40 }, (_, i) => `وسم${i}`);
    const longest = fit(
      platform,
      {
        title: rules.title ? letter.repeat(rules.title.max) : undefined,
        text: letter.repeat(Math.floor(rules.text.max / perLetter)),
        tags,
        alt: rules.alt ? 'وصف '.repeat(300) : undefined,
      },
      SAID,
    );
    return fitted(longest);
  }

  it.each(Object.keys(WRITING) as PublishingPlatform[])('%s: words at the room\'s limits pass the server\'s own schema', (platform) => {
    const options = withWords(platform, DEFAULTS[platform], atTheLimit(platform));
    const parsed = SCHEMAS[platform].safeParse(options);
    expect(parsed.success ? null : parsed.error.issues[0]?.message).toBeNull();
  });

  it.each(Object.keys(WRITING) as PublishingPlatform[])('%s: only the words are touched', (platform) => {
    const before = DEFAULTS[platform];
    const after = withWords(platform, before, { title: 'T', text: 'B', tags: ['a'], alt: 'alt' });
    const wordFields = new Set(['title', 'description', 'hashtags', 'caption', 'tags', 'text', 'altText', 'name']);
    for (const [field, value] of Object.entries(before)) {
      if (!wordFields.has(field)) expect((after as Record<string, unknown>)[field]).toEqual(value);
    }
  });
});
