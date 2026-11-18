import { describe, expect, it, vi } from 'vitest';

import { seekTo } from './image';

/**
 * A video as far as a seek goes, with a browser's own behaviour: while it seeks it has no frame to show
 * (`readyState` drops to 1), a seek asked for while another is under way replaces it, `seeked` is said once for the
 * seek that completes, and `loadeddata` is said once in the element's life, never again after a seek.
 */
class FakeVideo extends EventTarget {
  readyState = 4;
  seeking = false;
  error: null = null;
  private at = 0;
  private pending: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly seekMs: number | null = 5) {
    super();
  }

  get currentTime(): number {
    return this.at;
  }

  set currentTime(next: number) {
    this.at = next;
    this.seeking = true;
    this.readyState = 1;
    if (this.pending) clearTimeout(this.pending);
    // a seek that never completes: a line that stalled
    if (this.seekMs === null) return;
    this.pending = setTimeout(() => {
      this.seeking = false;
      this.readyState = 4;
      this.dispatchEvent(new Event('seeked'));
    }, this.seekMs);
  }
}

const asVideo = (fake: FakeVideo): HTMLVideoElement => fake as unknown as HTMLVideoElement;

describe('a video moved to a moment', () => {
  it('arrives, and says so', async () => {
    const video = new FakeVideo();
    await expect(seekTo(asVideo(video), 3)).resolves.toBe(true);
    expect(video.currentTime).toBe(3);
    expect(video.seeking).toBe(false);
  });

  it('arrives at once when it is already there', async () => {
    const video = new FakeVideo();
    await seekTo(asVideo(video), 2);
    await expect(seekTo(asVideo(video), 2)).resolves.toBe(true);
  });

  it('arrives when it is asked while another seek is under way', async () => {
    // the publish window's cover step asks for a strip of frames and for the moment chosen from one video: the
    // second asker found the video with no frame (it was seeking) and waited for a `loadeddata` that is said once
    const video = new FakeVideo();
    const first = seekTo(asVideo(video), 1);
    const second = seekTo(asVideo(video), 5);
    await expect(Promise.all([first, second])).resolves.toEqual([true, true]);
    expect(video.currentTime).toBe(5);
  });

  it('gives up on a seek that never completes, and says it did not arrive', async () => {
    vi.useFakeTimers();
    try {
      const video = new FakeVideo(null);
      const moved = seekTo(asVideo(video), 4);
      await vi.advanceTimersByTimeAsync(60_000);
      await expect(moved).resolves.toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
