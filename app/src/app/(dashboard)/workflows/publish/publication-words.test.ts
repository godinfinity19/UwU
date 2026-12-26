import { describe, expect, it } from 'vitest';

import { MESSAGES, type MessageKey } from '@/lib/messages';

import { failureWords, stateWords, waitingWords } from './publication-words';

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

describe('why a waiting publication has its time (ADR-158)', () => {
  it('says the platform’s limit moved it, for one the scheduler sent back to wait', () => {
    expect(waitingWords('scheduled', 'pub.err.limit')).toBe('pub.wait.limit');
  });

  it('says the server is being handed over, for one its server held back (ADR-199)', () => {
    expect(waitingWords('scheduled', 'err.handover')).toBe('err.handover');
    expect(waitingWords('failed', 'err.handover')).toBeNull();
  });

  it('says nothing more for one waiting for the time it was given, nor for one that failed for the limit', () => {
    expect(waitingWords('scheduled', null)).toBeNull();
    expect(waitingWords('failed', 'pub.err.limit')).toBeNull();
    expect(waitingWords('cancelled', 'pub.err.limit')).toBeNull();
  });
});

describe('why a publication failed, in our words', () => {
  const reasons = [...Object.keys(MESSAGES.en).filter((key) => key.startsWith('pub.err.')), 'err.handover', 'err.notFound'] as MessageKey[];

  it('says the reason its row kept, whichever it is: a refusal of ours is never put on the platform', () => {
    for (const reason of reasons) expect(failureWords(reason)).toBe(reason);
  });

  it('says it with nothing filled in, so no reason has a gap to show', () => {
    for (const reason of reasons) for (const table of Object.values(MESSAGES)) expect(table[reason], reason).not.toMatch(/\{\w+\}/);
  });

  it('reads a word it does not know, or none at all, as the platform’s plain refusal', () => {
    for (const unknown of ['a word of an older version', 'constructor', '', null]) expect(failureWords(unknown)).toBe('pub.err.rejected');
  });
});
