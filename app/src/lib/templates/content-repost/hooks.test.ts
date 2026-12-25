import { describe, expect, it, vi } from 'vitest';

import { buildHooksRequest, burnsOf, hookSourceOf, placeOf, readHooksRequest } from './hooks';
import { buildRunRequest, readRunRequest, type RunRequest } from './request';

const RUN = '7d3c3a3e-41a9-4a3b-9c1e-2f7c9b0a1d55';

describe('a hooks run\'s request', () => {
  it('names the run it burns and how many lines the writer wrote, never a line', () => {
    const request = buildHooksRequest(RUN, [{ written: true }, { written: false }, { written: true }]);
    expect(request).toEqual({ v: 1, hooksOf: RUN, written: 2, plain: 1 });
    expect(readHooksRequest(request)).toEqual(request);
  });

  it('is never read as a clips run\'s request, nor one as it', () => {
    const asked = buildRunRequest({ videoId: 'dQw4w9WgXcQ', facts: null, destinations: [], quality: 'max', count: 8, format: 'stories', style: 'passage' });
    expect(readHooksRequest(asked)).toBeNull();
    expect(readRunRequest(buildHooksRequest(RUN, [{ written: true }]))).toBeNull();
    expect(readHooksRequest({ v: 1, hooksOf: 'not a run', written: 1, plain: 0 })).toBeNull();
    expect(readHooksRequest(null)).toBeNull();
  });
});

describe('how many lines a kept burn may count', () => {
  it('is as many as a run makes clips (`limits.ts`), never a number of its own', async () => {
    vi.resetModules();
    vi.doMock('./limits', () => ({ CLIPS_PER_RUN_MAX: 4 }));
    const hooks = await import('./hooks');
    const kept = (written: number) => hooks.readHooksRequest({ v: 1, hooksOf: RUN, written, plain: 0 });

    expect([kept(4)?.written, kept(5)]).toEqual([4, null]);
    vi.doUnmock('./limits');
  });
});

describe('a stories run\'s burns', () => {
  const OTHER = '11111111-2222-4333-8444-555555555555';
  const row = (id: string, status: string, startedAt: string, hooksOf: string | null = RUN) => ({
    id,
    status,
    started_at: startedAt,
    request: hooksOf ? buildHooksRequest(hooksOf, [{ written: true }]) : { v: 1, source: 'youtube' },
  });

  it('are the newest burn of it, and the newest whose stories are there to be shown', () => {
    const rows = [
      row('a', 'succeeded', '2026-11-28T10:00:00Z'),
      row('b', 'failed', '2026-11-28T11:00:00Z'),
      row('c', 'succeeded', '2026-11-28T09:00:00Z'),
      row('d', 'succeeded', '2026-11-28T12:00:00Z', OTHER),
      row('e', 'running', '2026-11-28T13:00:00Z', null),
    ];
    const found = burnsOf(rows, RUN);
    expect(found.latest?.id).toBe('b');
    expect(found.done?.id).toBe('a');
  });

  it('are none for a run never burned', () => {
    expect(burnsOf([row('d', 'succeeded', '2026-11-28T12:00:00Z', OTHER)], RUN)).toEqual({ latest: null, done: null });
  });
});

describe('a story\'s place', () => {
  it('is a part of its passage, counted against the last part the run made', () => {
    expect(placeOf('passage', 3, [1, 2, 3, 5])).toEqual({ kind: 'part', n: 3, of: 5 });
    expect(placeOf('passage', 5, [1, 2, 3, 5])).toEqual({ kind: 'part', n: 5, of: 5 });
  });

  it('is a highlight of its own for a highlights run', () => {
    expect(placeOf('highlights', 2, [1, 2])).toEqual({ kind: 'highlight' });
  });

  it('is a clip of its own for a clips run, wherever it stands among them (ADR-152)', () => {
    expect(placeOf('clips', 1, [1, 2, 3])).toEqual({ kind: 'clip' });
    expect(placeOf('clips', 3, [1, 2, 3])).toEqual({ kind: 'clip' });
  });
});

describe('what a run made, as its hook lines are written for it', () => {
  const asked = (more: Partial<Parameters<typeof buildRunRequest>[0]> = {}): RunRequest =>
    buildRunRequest({ videoId: 'dQw4w9WgXcQ', facts: null, destinations: [], quality: 'max', count: 3, ...more });

  it('is clips for a clips run, and for one kept before stories, which names no format', () => {
    expect(hookSourceOf(asked())).toBe('clips');
    expect(hookSourceOf(asked({ format: 'clips' }))).toBe('clips');
  });

  it('is a stories run’s own style, which tells the writer where each story stands', () => {
    expect(hookSourceOf(asked({ format: 'stories', style: 'highlights' }))).toBe('highlights');
    expect(hookSourceOf(asked({ format: 'stories', style: 'passage' }))).toBe('passage');
  });
});
