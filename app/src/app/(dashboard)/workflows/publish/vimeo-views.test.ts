import { describe, expect, it } from 'vitest';

import type { DraftAccount } from '@/lib/publishing/draft';
import { viewsAllowed, withVimeoViews, type VimeoViewsRead } from './vimeo-views';

/**
 * A Vimeo account's plan in the publish window (ADR-136): Unlisted is for paid plans, and the Vimeo accounts turned
 * on share one set of choices, so a view is offered only where each account read so far allows it; an account whose
 * plan could not be read is offered locked, with why.
 */

const ALL = ['anybody', 'unlisted', 'nobody'] as const;
const FREE = ['anybody', 'nobody'] as const;
const ready = (value: readonly ('anybody' | 'unlisted' | 'nobody')[]): VimeoViewsRead => ({ status: 'ready', value });
const READING: VimeoViewsRead = { status: 'reading' };

const VIDEO: DraftAccount = { id: 'a0000000-0000-4000-8000-000000000009', platform: 'vimeo', name: 'Corner Shop', blocked: null };

describe('the privacy views the window offers for Vimeo', () => {
  it('are all three while no Vimeo account has answered', () => {
    expect(viewsAllowed([])).toEqual(ALL);
    expect(viewsAllowed([READING])).toEqual(ALL);
  });

  it('leave out Unlisted when any Vimeo account turned on is on a free plan', () => {
    expect(viewsAllowed([ready(ALL), ready(FREE)])).toEqual(FREE);
    expect(viewsAllowed([READING, ready(FREE)])).toEqual(FREE);
    expect(viewsAllowed([ready(ALL), READING])).toEqual(ALL);
  });
});

describe('a Vimeo account whose plan could not be read', () => {
  it('is offered locked, with why, and an account read or still reading is offered as it is', () => {
    expect(withVimeoViews(VIDEO, { status: 'failed', key: 'pub.err.expired' })).toEqual({ ...VIDEO, blocked: 'pub.err.expired' });
    expect(withVimeoViews(VIDEO, ready(FREE))).toBe(VIDEO);
    expect(withVimeoViews(VIDEO, READING)).toBe(VIDEO);
  });

  it('leaves every other platform’s account alone', () => {
    const page: DraftAccount = { id: 'a0000000-0000-4000-8000-000000000001', platform: 'facebook', name: 'Corner Shop', blocked: null };
    expect(withVimeoViews(page, { status: 'failed', key: 'pub.err.expired' })).toBe(page);
  });
});
