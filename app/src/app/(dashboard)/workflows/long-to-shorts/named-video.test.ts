import { describe, expect, it, vi } from 'vitest';

import { fail, ok } from '@/lib/action-result';
import type { ChosenVideo } from '@/lib/templates/content-repost/find';

import { holdTo, type CheckFile, type HoldControl } from './named-video';

/**
 * A video named before its file, on the channel's list, and then the file held to that one video. What is promised: a
 * file that is not the video leaves the video chosen, and a request nothing answered ends in words and is told once.
 */

const chosen: ChosenVideo = { videoId: 'abc123def45', accountId: 'account-1', title: 'My video', picture: '/api/channel-videos/row/picture', seconds: 2776 };
const file = new File([new Uint8Array([1, 2, 3])], 'my video.mp4', { type: 'video/mp4' });
const facts = { name: 'my video.mp4', sizeBytes: 3, durationMs: null };

const listening = () => ({ signal: new AbortController().signal, troubled: vi.fn<NonNullable<HoldControl['troubled']>>() });

describe('a file held to the chosen video', () => {
  it('is asked about against that one video, and is what a start takes, under the title YouTube gives now', async () => {
    const check = vi.fn<CheckFile>(async () => ok({ title: 'My video, renamed' }));
    const { seconds: _seconds, ...found } = chosen;
    expect(await holdTo(chosen, file, check, listening())).toEqual({ kind: 'found', file, facts, video: { ...found, title: 'My video, renamed' }, chosen });
    expect(check).toHaveBeenCalledExactlyOnceWith(chosen, facts);
  });

  it('leaves the video chosen when it is not its file, with why', async () => {
    expect(await holdTo(chosen, file, async () => fail('clips.err.fileMismatch'), listening())).toEqual({ kind: 'chosen', video: chosen, failure: fail('clips.err.fileMismatch') });
  });

  it('leaves the video chosen when nothing answered, says to reload where only that helps, and tells it once', async () => {
    const control = listening();
    expect(await holdTo(chosen, file, () => Promise.reject(new Error('the network')), control)).toEqual({ kind: 'chosen', video: chosen, failure: fail('clips.err.engine') });
    expect(control.troubled).toHaveBeenCalledOnce();
  });

  it('changes nothing once another file came in its place, whether an answer comes or a throw', async () => {
    const control = { signal: AbortSignal.abort(), troubled: vi.fn() };
    expect(await holdTo(chosen, file, async () => ok({ title: 'x' }), control)).toBeNull();
    expect(await holdTo(chosen, file, () => Promise.reject(new Error('late')), control)).toBeNull();
    expect(control.troubled).not.toHaveBeenCalled();
  });
});
