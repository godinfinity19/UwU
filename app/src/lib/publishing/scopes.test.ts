import { describe, expect, it, vi } from 'vitest';

import { META_SCOPES } from '@/lib/meta/login';
import { MESSAGES } from '@/lib/messages';

import { META_SCOPE_WORDS, SCOPE_WORDS, TIKTOK_SCOPE_WORDS, YOUTUBE_SCOPE_WORDS } from './scopes';

vi.mock('server-only', () => ({}));

const { YOUTUBE_SCOPES } = await import('@/lib/youtube/google');
const { TIKTOK_SCOPES } = await import('@/lib/tiktok/oauth');

describe('the permissions the Publishing page lists', () => {
  it('are exactly the ones Meta’s sign-in asks for, in its order', () => {
    expect(Object.keys(SCOPE_WORDS)).toEqual([...META_SCOPES]);
    expect(META_SCOPE_WORDS).toEqual(META_SCOPES.map((scope) => SCOPE_WORDS[scope]));
  });

  it('are exactly the ones Google’s and TikTok’s sign-ins ask for (ADR-118)', () => {
    expect(Object.keys(YOUTUBE_SCOPE_WORDS)).toEqual([...YOUTUBE_SCOPES]);
    expect(Object.keys(TIKTOK_SCOPE_WORDS)).toEqual([...TIKTOK_SCOPES]);
  });

  it('each have words in both languages', () => {
    for (const key of [...META_SCOPE_WORDS, ...Object.values(YOUTUBE_SCOPE_WORDS), ...Object.values(TIKTOK_SCOPE_WORDS)]) {
      expect(MESSAGES.en[key]).toBeTruthy();
      expect(MESSAGES.ar[key]).toBeTruthy();
    }
  });
});
