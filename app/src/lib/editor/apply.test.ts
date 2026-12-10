import { describe, expect, it } from 'vitest';

import { defaultYouTube } from '@/lib/publishing/options/defaults';

import { withTranslation } from './apply';

/**
 * A YouTube video's words in another language (ADR-155), as the editor wrote them in that language: laid into that
 * language's own title and description by the window, which may have changed while the editor wrote.
 */

const WORDS = { title: 'Stand up again', text: 'How to get back up', tags: ['recovery'], alt: null };
const options = {
  ...defaultYouTube(),
  title: 'قوم تاني',
  tags: ['تعافي'],
  translations: [
    { language: 'en', title: '', description: '' },
    { language: 'fr', title: 'Debout', description: 'Comment se relever' },
  ],
};

describe('a YouTube video’s words in another language, as the editor wrote them', () => {
  it('fills that language’s title and description, and touches nothing else', () => {
    const next = withTranslation(options, 'en', WORDS);
    expect(next.translations).toEqual([
      { language: 'en', title: 'Stand up again', description: 'How to get back up' },
      { language: 'fr', title: 'Debout', description: 'Comment se relever' },
    ]);
    // the video's own words and its tags stay the person's: the editor's tags are not the video's
    expect(next.title).toBe('قوم تاني');
    expect(next.tags).toEqual(['تعافي']);
  });

  it('never brings back a language removed while the editor wrote', () => {
    expect(withTranslation({ ...options, translations: [] }, 'en', WORDS).translations).toEqual([]);
  });
});
