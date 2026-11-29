import { describe, expect, it } from 'vitest';

import type { ClipWords, WrittenWords } from '@/lib/editor/words';
import { publishRequestSchema } from '@/lib/publishing/options/schema';

import { composeClip, type ComposeInput } from './compose-clip';

/**
 * A clip's publish request, composed by the pipeline from the writer's words and the choices it was given: each
 * platform's words in its own fields, every other option as the publish window would start it, and the server's own
 * schema as the judge of each platform. What is promised: the request the pipeline keeps or sends is one the server
 * takes; a platform the writer held, or wrote nothing for, takes our plain words (the video's own title) and the clip
 * then waits for a person; a clip the writer found sensitive waits for a person too; TikTok goes as a draft for the
 * creator's inbox, its words chosen in TikTok; a Pin needs its board; and a platform whose words the server would
 * refuse is left out with why, never the whole clip.
 */

const words = (title: string | null, text: string, tags: string[] = []): WrittenWords => ({ title, text, tags, alt: null });

const FB = '11111111-1111-4111-8111-0000000000f1';
const IG = '11111111-1111-4111-8111-0000000000f2';
const YT = '11111111-1111-4111-8111-0000000000f3';
const TT = '11111111-1111-4111-8111-0000000000f4';
const PIN = '11111111-1111-4111-8111-0000000000f5';

const base = (overrides: Partial<ComposeInput> = {}): ComposeInput => ({
  runId: '44444444-4444-4444-8444-000000000013',
  clip: 2,
  accounts: [
    { id: FB, platform: 'facebook' },
    { id: IG, platform: 'instagram' },
    { id: YT, platform: 'youtube' },
  ],
  written: {
    words: {
      facebook: words('A year of the podcast', 'What changed in a year.', ['podcast']),
      instagram: words(null, 'What changed in a year.', ['podcast', 'tarot']),
      youtube: words('A year of the podcast, in one minute', 'What changed in a year.', ['podcast', 'one year']),
    },
    held: {},
    sensitive: [],
  },
  plain: { title: 'The whole episode <live>' },
  choices: { youtubePrivacy: 'public', pinterestBoards: {}, locale: 'ar' },
  when: { mode: 'now' },
  ...overrides,
});

describe('a clip’s request, composed', () => {
  it('lays the writer’s words in each platform’s fields, sets the rest as the window starts it, and is taken by the server', () => {
    const composed = composeClip(base());
    expect(composed.request.facebook).toMatchObject({ title: 'A year of the podcast', description: 'What changed in a year.', hashtags: ['podcast'], draft: false });
    expect(composed.request.instagram).toMatchObject({ caption: 'What changed in a year.', hashtags: ['podcast', 'tarot'], shareToFeed: true });
    expect(composed.request.youtube).toMatchObject({ title: 'A year of the podcast, in one minute', tags: ['podcast', 'one year'], privacy: 'public', madeForKids: false });
    expect(composed.request.accountIds).toEqual([FB, IG, YT]);
    expect(composed.skipped).toEqual([]);
    expect(composed.mayGoAlone).toBe(true);
    expect(publishRequestSchema.safeParse(composed.request).success).toBe(true);
  });

  it('gives a platform the writer held our plain words, and the clip then waits for a person', () => {
    const composed = composeClip(base({ written: { ...base().written!, held: { youtube: 'unfaithful' } } }));
    expect(composed.request.youtube?.title).toBe('The whole episode live');
    expect(composed.written).toBe(false);
    expect(composed.mayGoAlone).toBe(false);
    expect(publishRequestSchema.safeParse(composed.request).success).toBe(true);
  });

  it('makes a clip the writer found sensitive wait for a person, its words kept', () => {
    const composed = composeClip(base({ written: { ...base().written!, sensitive: ['health-claim'] } }));
    expect(composed.request.facebook?.title).toBe('A year of the podcast');
    expect(composed.written).toBe(true);
    expect(composed.mayGoAlone).toBe(false);
  });

  it('writes our plain words everywhere when there is no writer, cut to each platform and clean of what the server refuses', () => {
    const long = 'A very long title '.repeat(12).trim();
    const composed = composeClip(base({ written: null, plain: { title: long } }));
    expect(composed.request.youtube?.title.length).toBeLessThanOrEqual(100);
    expect(composed.request.facebook?.title.length).toBeLessThanOrEqual(255);
    expect(composed.mayGoAlone).toBe(false);
    expect(publishRequestSchema.safeParse(composed.request).success).toBe(true);
  });

  it('sends TikTok as a draft for the creator’s inbox, with no visibility and no words of ours', () => {
    const composed = composeClip(base({ accounts: [{ id: TT, platform: 'tiktok' }], written: { words: { tiktok: words(null, 'Hello') }, held: {}, sensitive: [] } }));
    expect(composed.request.tiktok).toMatchObject({ draft: true, privacy: null });
    expect(composed.request.accountIds).toEqual([TT]);
    expect(publishRequestSchema.safeParse(composed.request).success).toBe(true);
  });

  it('leaves out a Pin with no board, with why, and takes one whose board was chosen', () => {
    const accounts = [{ id: PIN, platform: 'pinterest' as const }];
    const pinWords: ClipWords = { pinterest: words('A year', 'What changed.', ['podcast']) };
    const none = composeClip(base({ accounts, written: { words: pinWords, held: {}, sensitive: [] } }));
    expect(none.request.accountIds).toEqual([]);
    expect(none.request.pinterest).toBeNull();
    expect(none.skipped).toEqual([{ accountId: PIN, why: 'noBoard' }]);

    const chosen = composeClip(base({ accounts, written: { words: pinWords, held: {}, sensitive: [] }, choices: { youtubePrivacy: 'public', pinterestBoards: { [PIN]: '987654' }, locale: 'en' } }));
    expect(chosen.request.accountIds).toEqual([PIN]);
    expect(chosen.request.pinterest).toMatchObject({ title: 'A year', boards: { [PIN]: '987654' } });
    expect(publishRequestSchema.safeParse(chosen.request).success).toBe(true);
  });

  it('leaves out a platform whose words the server would refuse, never the whole clip', () => {
    // a YouTube video needs a title: no words from the writer and no plain title leave nothing to send
    const composed = composeClip(base({ written: { words: { facebook: words('A', 'B') }, held: {}, sensitive: [] }, plain: { title: '   ' } }));
    expect(composed.request.accountIds).toEqual([FB, IG]);
    expect(composed.request.youtube).toBeNull();
    expect(composed.skipped).toEqual([{ accountId: YT, why: 'refused' }]);
    expect(publishRequestSchema.safeParse(composed.request).success).toBe(true);
  });

  it('names each account once, in the order it was given', () => {
    const composed = composeClip(base({ accounts: [{ id: FB, platform: 'facebook' }, { id: FB, platform: 'facebook' }, { id: IG, platform: 'instagram' }] }));
    expect(composed.request.accountIds).toEqual([FB, IG]);
  });
});
