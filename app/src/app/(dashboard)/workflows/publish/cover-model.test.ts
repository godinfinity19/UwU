import { describe, expect, it } from 'vitest';

import { INSTAGRAM, TIKTOK } from '@/lib/publishing/options/limits';

import { AUTO_COVER, coverSaying, needsDrawing, resolveCover, willHavePicture, type CoverPick, type Covers } from './cover-model';

const picture = new Blob(['a picture'], { type: 'image/jpeg' });
const frame = new Blob(['a frame'], { type: 'image/jpeg' });

const shared = (pick: CoverPick, own: Covers['own'] = {}): Covers => ({ shared: pick, own });

describe('one cover for the clip, as far as each platform takes it', () => {
  it('sends a picture of the person’s to the platforms that take a picture', () => {
    const covers = shared({ mode: 'upload', image: picture });
    expect(resolveCover('facebook', covers, true)).toEqual({ pick: { mode: 'upload', image: picture }, from: 'shared' });
    expect(resolveCover('pinterest', covers, true)).toEqual({ pick: { mode: 'upload', image: picture }, from: 'shared' });
  });

  it('gives the platforms that take a moment the shared moment, without its picture', () => {
    const covers = shared({ mode: 'frame', atMs: 4200, image: frame });
    expect(resolveCover('instagram', covers, true)).toEqual({ pick: { mode: 'frame', atMs: 4200, image: null }, from: 'shared' });
    expect(resolveCover('tiktok', covers, true)).toEqual({ pick: { mode: 'frame', atMs: 4200, image: null }, from: 'shared' });
  });

  it('never sends a moment later than a platform takes', () => {
    const late = Math.max(INSTAGRAM.coverAtMsMax, TIKTOK.coverAtMsMax) + 60_000;
    const covers = shared({ mode: 'frame', atMs: late, image: frame });
    expect(resolveCover('instagram', covers, true).pick).toEqual({ mode: 'frame', atMs: INSTAGRAM.coverAtMsMax, image: null });
    expect(resolveCover('tiktok', covers, true).pick).toEqual({ mode: 'frame', atMs: TIKTOK.coverAtMsMax, image: null });
  });

  it('leaves a platform that takes only a moment to its own cover when the shared one is a picture', () => {
    const covers = shared({ mode: 'upload', image: picture });
    expect(resolveCover('instagram', covers, true)).toEqual({ pick: AUTO_COVER, from: 'fallback' });
    expect(coverSaying('instagram', covers, true)).toBe('momentOnly');
    expect(coverSaying('tiktok', covers, true)).toBe('momentOnly');
  });

  it('lets a platform’s own cover win over the shared one', () => {
    const covers = shared({ mode: 'upload', image: picture }, { instagram: { mode: 'frame', atMs: 900, image: null } });
    expect(resolveCover('instagram', covers, true)).toEqual({ pick: { mode: 'frame', atMs: 900, image: null }, from: 'own' });
    expect(coverSaying('instagram', covers, true)).toBe('own.frame');
    // the others still follow the shared one
    expect(coverSaying('facebook', covers, true)).toBe('shared.upload');
  });

  it('gives a Pin the clip’s first frame when nothing was chosen, since a Pin is refused without a cover', () => {
    const covers = shared(AUTO_COVER);
    expect(resolveCover('pinterest', covers, true)).toEqual({ pick: { mode: 'frame', atMs: 0, image: null }, from: 'fallback' });
    expect(coverSaying('pinterest', covers, true)).toBe('firstFrame');
  });

  it('asks for a picture for a Pin when the clip kept no small copy to take a frame from', () => {
    const covers = shared(AUTO_COVER);
    expect(resolveCover('pinterest', covers, false)).toEqual({ pick: { mode: 'upload', image: null }, from: 'fallback' });
    expect(coverSaying('pinterest', covers, false)).toBe('needsPicture');
  });

  it('says what each platform does when nothing was chosen', () => {
    const covers = shared(AUTO_COVER);
    expect(coverSaying('facebook', covers, true)).toBe('shared.auto');
    expect(coverSaying('instagram', covers, true)).toBe('shared.auto');
  });

  it('says so for the platforms whose cover this window does not choose', () => {
    const covers = shared({ mode: 'upload', image: picture });
    // YouTube's API takes a cover the product does not send yet; Snapchat's and X's take none
    expect(coverSaying('youtube', covers, true)).toBe('soon');
    expect(coverSaying('snapchat', covers, true)).toBe('none');
    expect(coverSaying('x', covers, true)).toBe('none');
  });

  it('says a platform whose post is finished in its own app chooses its cover there, whatever was chosen here', () => {
    const covers = shared({ mode: 'frame', atMs: 4200, image: null });
    expect(coverSaying('tiktok', covers, true, true)).toBe('inApp');
    expect(coverSaying('tiktok', covers, true)).toBe('shared.frame');
  });
});

describe('whether a Pin will have its cover when it is sent', () => {
  it('will, from a picture ready or a frame the window can still draw from the clip’s small copy', () => {
    expect(willHavePicture('pinterest', shared({ mode: 'upload', image: picture }), true)).toBe(true);
    expect(willHavePicture('pinterest', shared(AUTO_COVER), true)).toBe(true);
    expect(willHavePicture('pinterest', shared({ mode: 'frame', atMs: 3000, image: null }), true)).toBe(true);
  });

  it('will not, while a picture is asked for and none is picked', () => {
    expect(willHavePicture('pinterest', shared(AUTO_COVER), false)).toBe(false);
    expect(willHavePicture('pinterest', shared({ mode: 'upload', image: null }), true)).toBe(false);
  });
});

describe('a frame that still has to be drawn', () => {
  it('is one a platform takes as a picture and has no picture yet', () => {
    expect(needsDrawing('pinterest', { mode: 'frame', atMs: 0, image: null })).toBe(true);
    expect(needsDrawing('facebook', { mode: 'frame', atMs: 1500, image: null })).toBe(true);
  });

  it('is never one that is drawn already, a moment a platform draws itself, or another kind of cover', () => {
    expect(needsDrawing('facebook', { mode: 'frame', atMs: 1500, image: frame })).toBe(false);
    expect(needsDrawing('instagram', { mode: 'frame', atMs: 1500, image: null })).toBe(false);
    expect(needsDrawing('facebook', { mode: 'upload', image: null })).toBe(false);
    expect(needsDrawing('facebook', AUTO_COVER)).toBe(false);
  });
});
