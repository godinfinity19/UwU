import { describe, expect, it } from 'vitest';

import { whyNotMade } from './not-made';

/**
 * Why a video cannot be made, in one place for the pasted link and the channel's list: what YouTube says of it first,
 * then whether it says how long it is, then whether that is long enough.
 */

describe('why a video cannot be made', () => {
  it('is nothing for one that is public, over, processed and long enough', () => {
    expect(whyNotMade('eligible', 1200)).toBeNull();
  });

  it('is what YouTube says of it, whatever its length', () => {
    for (const why of ['not-public', 'live', 'not-ready', 'gone'] as const) {
      expect(whyNotMade(why, 1200)).toBe(why);
      expect(whyNotMade(why, 0)).toBe(why);
      expect(whyNotMade(why, null)).toBe(why);
    }
  });

  it('is its missing length when YouTube gives none, never that it is short', () => {
    expect(whyNotMade('short', 0)).toBe('no-length');
    expect(whyNotMade('short', null)).toBe('no-length');
    // a kept video nobody has described yet, or described while it was being processed
    expect(whyNotMade(null, null)).toBe('no-length');
    expect(whyNotMade('eligible', 0)).toBe('no-length');
  });

  it('is that it is short once a length says so', () => {
    expect(whyNotMade('short', 299)).toBe('short');
  });

  it('is nothing for a video whose standing is not known yet but whose length is', () => {
    expect(whyNotMade(null, 1200)).toBeNull();
  });
});
