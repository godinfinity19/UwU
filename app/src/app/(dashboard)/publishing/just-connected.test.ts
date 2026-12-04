import { describe, expect, it } from 'vitest';

import { justConnectedChannel } from './just-connected';

/** Which channel the Publishing page names when Google's sign-in comes back connected. */

const facebook = { id: 'page-1', platform: 'facebook', connectedAt: '2026-12-04T10:00:00.000Z' };
const older = { id: 'yt-1', platform: 'youtube', connectedAt: '2026-11-20T09:00:00.000Z' };
const newer = { id: 'yt-2', platform: 'youtube', connectedAt: '2026-12-04T09:59:00.000Z' };

describe('the channel a YouTube sign-in just kept', () => {
  it('is the YouTube channel written last, whatever was connected on another platform since', () => {
    expect(justConnectedChannel([older, facebook, newer], { platform: 'youtube', outcome: 'connected' })).toBe(newer);
  });

  it('is none for a sign-in that did not connect, or for another platform’s', () => {
    expect(justConnectedChannel([older, newer], { platform: 'youtube', outcome: 'scope' })).toBeNull();
    expect(justConnectedChannel([older, newer], { platform: 'tiktok', outcome: 'connected' })).toBeNull();
    expect(justConnectedChannel([older, newer], null)).toBeNull();
  });

  it('is none when no YouTube channel is kept (the page could not read it)', () => {
    expect(justConnectedChannel([facebook], { platform: 'youtube', outcome: 'connected' })).toBeNull();
  });
});
