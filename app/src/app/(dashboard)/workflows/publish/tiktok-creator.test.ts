import { describe, expect, it } from 'vitest';

import type { TikTokCreator } from '@/lib/publishing/options/types';

import type { DraftAccount } from '@/lib/publishing/draft';
import { withCreator, type CreatorState } from './tiktok-creator';

/**
 * A TikTok account as the publish window offers it once its settings are read (ADR-118): TikTok's guidelines ask the
 * window to check the clip against the longest video the account may post, and an account whose settings could not
 * be read cannot be posted to as the guidelines ask, so it is not offered. Nothing else about an account changes.
 */

const CREATOR: DraftAccount = { id: 'a0000000-0000-4000-8000-000000000004', platform: 'tiktok', name: 'Corner Shop', blocked: null };
const PAGE: DraftAccount = { id: 'a0000000-0000-4000-8000-000000000001', platform: 'facebook', name: 'Corner Shop', blocked: null };

const settings = (maxSeconds: number | null): CreatorState => {
  const creator: TikTokCreator = {
    nickname: 'Corner Shop',
    username: 'cornershop',
    privacyOptions: ['PUBLIC_TO_EVERYONE'],
    commentDisabled: false,
    duetDisabled: false,
    stitchDisabled: false,
    maxSeconds,
  };
  return { status: 'ready', creator };
};

describe('withCreator', () => {
  it('does not offer a clip longer than the account may post, and offers one within it', () => {
    expect(withCreator(CREATOR, settings(60), 61.5).blocked).toBe('pub.err.tooLong');
    expect(withCreator(CREATOR, settings(600), 61.5).blocked).toBeNull();
  });

  it('does not offer an account whose settings could not be read, and says why', () => {
    expect(withCreator(CREATOR, { status: 'failed', key: 'pub.err.expired' }, 30).blocked).toBe('pub.err.expired');
  });

  it('leaves an account alone while its settings are read, when the clip’s length is not known, or when TikTok names no longest', () => {
    expect(withCreator(CREATOR, { status: 'reading' }, 61.5)).toBe(CREATOR);
    expect(withCreator(CREATOR, settings(60), null)).toBe(CREATOR);
    expect(withCreator(CREATOR, settings(null), 61.5)).toBe(CREATOR);
  });

  it('never touches an account of another platform, nor one already held back for its own reason', () => {
    expect(withCreator(PAGE, { status: 'failed', key: 'pub.err.expired' }, 61.5)).toBe(PAGE);
    const held = { ...CREATOR, blocked: 'pub.err.length' as const };
    expect(withCreator(held, settings(60), 61.5)).toBe(held);
  });
});
