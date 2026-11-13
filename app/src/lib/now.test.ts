import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { nowInstant, runningNow, setNow } from './now';

describe('the running clock', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['performance'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps running from the instant the server stamped, while labels stay pinned to it', () => {
    setNow('2026-11-11T19:00:00.000Z');
    vi.advanceTimersByTime(5_000);

    expect(runningNow()).toBe(Date.parse('2026-11-11T19:00:05.000Z'));
    expect(nowInstant().toISOString()).toBe('2026-11-11T19:00:00.000Z');
  });

  it('is not wound back by a render that pins the same instant again', () => {
    setNow('2026-11-11T19:10:00.000Z');
    vi.advanceTimersByTime(7_000);
    setNow('2026-11-11T19:10:00.000Z');

    expect(runningNow()).toBe(Date.parse('2026-11-11T19:10:07.000Z'));
  });

  it('starts again from a newer stamp, and ignores one that is not a date', () => {
    setNow('2026-11-11T19:20:00.000Z');
    vi.advanceTimersByTime(60_000);
    setNow('2026-11-11T19:20:58.000Z');
    setNow('not a date');
    vi.advanceTimersByTime(1_000);

    expect(runningNow()).toBe(Date.parse('2026-11-11T19:20:59.000Z'));
  });
});
