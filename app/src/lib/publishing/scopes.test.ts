import { describe, expect, it, vi } from 'vitest';

import { META_SCOPES } from '@/lib/meta/login';
import { MESSAGES } from '@/lib/messages';

import {
  META_SCOPE_WORDS,
  PINTEREST_SCOPE_WORDS,
  SCOPE_WORDS,
  SNAPCHAT_SCOPE_WORDS,
  TIKTOK_SCOPE_WORDS,
  VIMEO_SCOPE_WORDS,
  X_SCOPE_WORDS,
  YOUTUBE_SCOPE_WORDS,
} from './scopes';

vi.mock('server-only', () => ({}));

const { YOUTUBE_SCOPES } = await import('@/lib/youtube/google');
const { TIKTOK_SCOPES } = await import('@/lib/tiktok/oauth');
const { SNAPCHAT_SCOPES } = await import('@/lib/snapchat/oauth');
const { X_SCOPES } = await import('@/lib/x/oauth');
const { PINTEREST_SCOPES } = await import('@/lib/pinterest/oauth');
const { VIMEO_SCOPES } = await import('@/lib/vimeo/oauth');

describe('the permissions the Publishing page lists', () => {
  it('are exactly the ones Meta’s sign-in asks for, in its order', () => {
    expect(Object.keys(SCOPE_WORDS)).toEqual([...META_SCOPES]);
    expect(META_SCOPE_WORDS).toEqual(META_SCOPES.map((scope) => SCOPE_WORDS[scope]));
  });

  it('are exactly the ones Google’s, TikTok’s, Snap’s, X’s, Pinterest’s and Vimeo’s sign-ins ask for (ADR-118…ADR-121, ADR-136)', () => {
    expect(Object.keys(YOUTUBE_SCOPE_WORDS)).toEqual([...YOUTUBE_SCOPES]);
    expect(Object.keys(TIKTOK_SCOPE_WORDS)).toEqual([...TIKTOK_SCOPES]);
    expect(Object.keys(SNAPCHAT_SCOPE_WORDS)).toEqual([...SNAPCHAT_SCOPES]);
    expect(Object.keys(X_SCOPE_WORDS)).toEqual([...X_SCOPES]);
    expect(Object.keys(PINTEREST_SCOPE_WORDS)).toEqual([...PINTEREST_SCOPES]);
    expect(Object.keys(VIMEO_SCOPE_WORDS)).toEqual([...VIMEO_SCOPES]);
  });

  const everyWords = [
    ...META_SCOPE_WORDS,
    ...Object.values(YOUTUBE_SCOPE_WORDS),
    ...Object.values(TIKTOK_SCOPE_WORDS),
    ...Object.values(SNAPCHAT_SCOPE_WORDS),
    ...Object.values(X_SCOPE_WORDS),
    ...Object.values(PINTEREST_SCOPE_WORDS),
    ...Object.values(VIMEO_SCOPE_WORDS),
  ];

  it('each have words in both languages', () => {
    for (const key of everyWords) {
      expect(MESSAGES.en[key]).toBeTruthy();
      expect(MESSAGES.ar[key]).toBeTruthy();
    }
  });

  // One sign-in reads a picture: YouTube's, which keeps the channel's picture with its name and handle so a page shows
  // which channel it acts for (migration 0030). Every other platform keeps an id and a name and no picture. The words
  // were written from what each scope allows and the app does; a platform's reviewer compares the two (BUG-39).
  const channelRead = YOUTUBE_SCOPE_WORDS['https://www.googleapis.com/auth/youtube.readonly'];

  it('say YouTube’s read scope shows the channel’s picture, since the sign-in keeps it', () => {
    expect(MESSAGES.en[channelRead]).toMatch(/picture/i);
    expect(MESSAGES.ar[channelRead]).toMatch(/صورت/);
  });

  it('say nothing of a picture for any other permission, since no other sign-in reads one (BUG-39)', () => {
    for (const key of everyWords.filter((words) => words !== channelRead)) {
      expect(MESSAGES.en[key], key).not.toMatch(/picture|photo|avatar|image/i);
      expect(MESSAGES.ar[key], key).not.toMatch(/صور/);
    }
  });
});
