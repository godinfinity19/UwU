import { describe, expect, it } from 'vitest';

import { stateWords } from './publication-words';

/**
 * How a publication stands, in the words every page that names one reads (ADR-108, ADR-126): a state is its own word,
 * and a draft is named by where it waits, on a Facebook Page or in the creator's TikTok inbox.
 */

describe('a publication’s state in our words', () => {
  it('names a draft by where it waits: on a Facebook Page, or in the creator’s TikTok inbox', () => {
    expect(stateWords('draft', 'facebook')).toBe('pubstate.draft');
    expect(stateWords('draft', 'tiktok')).toBe('pubstate.inbox');
  });

  it('names every other state by itself, and a draft whose account is gone as a Page’s', () => {
    expect(stateWords('published', 'tiktok')).toBe('pubstate.published');
    expect(stateWords('processing', 'facebook')).toBe('pubstate.processing');
    expect(stateWords('draft', null)).toBe('pubstate.draft');
  });
});
