import { describe, expect, it, vi } from 'vitest';

import { fail, ok } from '@/lib/action-result';
import { LINK_WORDS, type ChosenVideo, type LinkAnswer, type LinkRefusal, type PickedVideo } from '@/lib/templates/content-repost/find';

import { holdTo, nameByLink, type CheckFile, type NamingControl, type ReadLink } from './named-video';

/**
 * A video named before its file: by its link, which is only a name, and then the file held to that one video. What is
 * promised: text that names no video is refused here with nothing asked, each refusal of YouTube has its own words, a
 * file that is not the video leaves the video chosen, and a request nothing answered ends in words and is told once.
 */

const LINK = 'https://www.youtube.com/watch?v=abc123def45&t=30s';
const chosen: ChosenVideo = { videoId: 'abc123def45', accountId: 'account-1', title: 'My video', picture: '/api/channel-videos/row/picture', seconds: 2776 };
/** The same video where Google may hand its file over: with its row on the channel's list. */
const picked: PickedVideo = { ...chosen, rowId: 'row-1' };
const file = new File([new Uint8Array([1, 2, 3])], 'my video.mp4', { type: 'video/mp4' });
const facts = { name: 'my video.mp4', sizeBytes: 3, durationMs: null };

const listening = () => ({ signal: new AbortController().signal, troubled: vi.fn<NonNullable<NamingControl['troubled']>>() });
const aborted = (): AbortSignal => AbortSignal.abort();

describe('a video named by its link', () => {
  it('is chosen once YouTube says it is theirs, and waits for its file', async () => {
    const ask = vi.fn<ReadLink>(async () => ok<LinkAnswer>({ state: 'yours', video: chosen }));
    expect(await nameByLink(LINK, ask, listening())).toEqual({ kind: 'chosen', video: chosen, failure: null });
    expect(ask).toHaveBeenCalledExactlyOnceWith(LINK);
  });

  it('needs no file where the answer has its row, by which Google is asked for one', async () => {
    expect(await nameByLink(LINK, async () => ok<LinkAnswer>({ state: 'yours', video: picked }), listening())).toEqual({ kind: 'picked', video: picked, failure: null });
  });

  it.each(['my first episode', 'https://vimeo.com/76979871', 'https://www.youtube.com/@cornershop', 'https://youtube.com.evil.test/watch?v=abc123def45'])('asks nothing about %j, and says it is no link to a video', async (text) => {
    const ask = vi.fn<ReadLink>();
    expect(await nameByLink(text, ask, listening())).toEqual({ kind: 'refused', failure: fail('lts.link.notALink'), link: text });
    expect(ask).not.toHaveBeenCalled();
  });

  it('gives each refusal its own words, keeps the link, and calls none of them trouble', async () => {
    for (const why of Object.keys(LINK_WORDS) as LinkRefusal[]) {
      const control = listening();
      expect(await nameByLink(LINK, async () => ok<LinkAnswer>({ state: 'refused', why }), control), why).toEqual({ kind: 'refused', failure: fail(LINK_WORDS[why]), link: LINK });
      expect(control.troubled, why).not.toHaveBeenCalled();
    }
    expect(new Set(Object.values(LINK_WORDS)).size).toBe(Object.keys(LINK_WORDS).length);
  });

  it('hands a failure of the server on as it is', async () => {
    expect(await nameByLink(LINK, async () => fail('clips.err.connectChannel'), listening())).toEqual({ kind: 'refused', failure: fail('clips.err.connectChannel'), link: LINK });
  });

  it('ends in words when nothing answered, and tells it once', async () => {
    const control = listening();
    const lost = new Error('the network');
    expect(await nameByLink(LINK, () => Promise.reject(lost), control)).toEqual({ kind: 'refused', failure: fail('clips.err.engine'), link: LINK });
    expect(control.troubled).toHaveBeenCalledExactlyOnceWith(lost);
  });

  it('changes nothing once another came in its place, whether an answer comes or a throw', async () => {
    const control = { signal: aborted(), troubled: vi.fn() };
    expect(await nameByLink(LINK, async () => ok<LinkAnswer>({ state: 'yours', video: chosen }), control)).toBeNull();
    expect(await nameByLink(LINK, () => Promise.reject(new Error('late')), control)).toBeNull();
    expect(control.troubled).not.toHaveBeenCalled();
  });
});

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

  it('holds the same for one that needs no file: the person’s own is what a start takes, and any other leaves the video picked', async () => {
    const { seconds: _seconds, ...found } = chosen;
    expect(await holdTo(picked, file, async () => ok({ title: 'My video' }), listening())).toEqual({ kind: 'found', file, facts, video: found, chosen: picked });
    expect(await holdTo(picked, file, async () => fail('clips.err.fileMismatch'), listening())).toEqual({ kind: 'picked', video: picked, failure: fail('clips.err.fileMismatch') });
  });

  it('changes nothing once another file came in its place', async () => {
    expect(await holdTo(chosen, file, async () => ok({ title: 'x' }), { signal: aborted() })).toBeNull();
  });
});
