import { describe, expect, it } from 'vitest';

import { INSTAGRAM, TIKTOK } from '@/lib/publishing/options/limits';

import {
  AUTO_COVER,
  coverSaying,
  momentOf,
  needsDrawing,
  ownModes,
  pictureFor,
  resolveCover,
  sharedModes,
  willHavePicture,
  type CoverPick,
  type Covers,
} from './cover-model';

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
    expect(resolveCover('vimeo', covers, true)).toEqual({ pick: { mode: 'frame', atMs: 4200, image: null }, from: 'shared' });
    expect(momentOf('vimeo', covers, true)).toBe(4200);
  });

  it('never sends a moment later than a platform takes', () => {
    const late = Math.max(INSTAGRAM.coverAtMsMax, TIKTOK.coverAtMsMax) + 60_000;
    const covers = shared({ mode: 'frame', atMs: late, image: frame });
    expect(resolveCover('instagram', covers, true).pick).toEqual({ mode: 'frame', atMs: INSTAGRAM.coverAtMsMax, image: null });
    expect(resolveCover('tiktok', covers, true).pick).toEqual({ mode: 'frame', atMs: TIKTOK.coverAtMsMax, image: null });
  });

  it('sends Instagram and YouTube the picture too, and leaves TikTok, which takes only a moment, to its own cover', () => {
    const covers = shared({ mode: 'upload', image: picture });
    expect(resolveCover('instagram', covers, true)).toEqual({ pick: { mode: 'upload', image: picture }, from: 'shared' });
    expect(resolveCover('youtube', covers, true)).toEqual({ pick: { mode: 'upload', image: picture }, from: 'shared' });
    expect(resolveCover('tiktok', covers, true)).toEqual({ pick: AUTO_COVER, from: 'fallback' });
    expect(coverSaying('tiktok', covers, true)).toBe('momentOnly');
  });

  it('sends the cinematic cover as a picture wherever one is taken, and TikTok the moment it was painted from', () => {
    const covers = shared({ mode: 'cinematic', atMs: 21_500, image: picture });
    for (const platform of ['facebook', 'instagram', 'youtube', 'pinterest'] as const) {
      expect(resolveCover(platform, covers, true), platform).toEqual({ pick: { mode: 'cinematic', atMs: 21_500, image: picture }, from: 'shared' });
      expect(pictureFor(platform, covers, true), platform).toBe(picture);
    }
    expect(resolveCover('tiktok', covers, true)).toEqual({ pick: { mode: 'frame', atMs: 21_500, image: null }, from: 'fallback' });
    expect(coverSaying('tiktok', covers, true)).toBe('smileMoment');
    expect(momentOf('tiktok', covers, true)).toBe(21_500);
    // Vimeo too draws its cover from a moment: it gets the smile
    expect(coverSaying('vimeo', covers, true)).toBe('smileMoment');
    expect(momentOf('vimeo', covers, true)).toBe(21_500);
    expect(pictureFor('vimeo', covers, true)).toBeNull();
    // Instagram takes the picture, so no moment goes with it
    expect(momentOf('instagram', covers, true)).toBeNull();
    expect(coverSaying('facebook', covers, true)).toBe('shared.cinematic');
  });

  it('sends what nothing chosen sends while the cinematic cover is not made: no picture, and a Pin its first frame', () => {
    const covers = shared({ mode: 'cinematic', atMs: 3000, image: null });
    expect(pictureFor('facebook', covers, true)).toBeNull();
    expect(momentOf('tiktok', covers, true)).toBeNull();
    expect(coverSaying('facebook', covers, true)).toBe('shared.auto');
    expect(resolveCover('pinterest', covers, true)).toEqual({ pick: { mode: 'frame', atMs: 0, image: null }, from: 'fallback' });
  });

  it('draws a frame as a picture for the platforms that take one, and gives Instagram and TikTok its moment', () => {
    const covers = shared({ mode: 'frame', atMs: 4200, image: null });
    expect(pictureFor('facebook', covers, true)).toBe('draw');
    expect(pictureFor('youtube', covers, true)).toBe('draw');
    expect(pictureFor('instagram', covers, true)).toBeNull();
    expect(momentOf('instagram', covers, true)).toBe(4200);
    expect(pictureFor('facebook', shared({ mode: 'frame', atMs: 4200, image: frame }), true)).toBe(frame);
    expect(pictureFor('facebook', shared(AUTO_COVER), true)).toBeNull();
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
    // Snapchat's and X's APIs take none; Vimeo takes a moment, so a picture leaves it to its own
    expect(coverSaying('youtube', covers, true)).toBe('shared.upload');
    expect(coverSaying('vimeo', covers, true)).toBe('momentOnly');
    expect(coverSaying('snapchat', covers, true)).toBe('none');
    expect(coverSaying('x', covers, true)).toBe('none');
  });

  it('offers a cinematic cover only where the clip kept a small copy and the editor is there, and TikTok no picture at all', () => {
    expect(sharedModes({ hasPreview: true, canPaint: true })).toEqual(['auto', 'cinematic', 'frame', 'upload']);
    expect(sharedModes({ hasPreview: true, canPaint: false })).toEqual(['auto', 'frame', 'upload']);
    expect(sharedModes({ hasPreview: false, canPaint: true })).toEqual(['auto', 'upload']);
    expect(ownModes('tiktok', { hasPreview: true, canPaint: true })).toEqual(['auto', 'frame']);
    expect(ownModes('vimeo', { hasPreview: true, canPaint: true })).toEqual(['auto', 'frame']);
    expect(ownModes('vimeo', { hasPreview: false, canPaint: true })).toEqual(['auto']);
    // the cinematic cover is the clip's, painted once: no platform is given one of its own
    expect(ownModes('pinterest', { hasPreview: true, canPaint: true })).toEqual(['frame', 'upload']);
    expect(ownModes('facebook', { hasPreview: true, canPaint: true })).toEqual(['auto', 'frame', 'upload']);
    expect(ownModes('youtube', { hasPreview: false, canPaint: true })).toEqual(['auto', 'upload']);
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
