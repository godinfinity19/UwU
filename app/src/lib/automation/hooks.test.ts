import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const state = vi.hoisted(() => ({
  model: { name: 'writer' } as unknown,
  write: vi.fn(),
  clip: vi.fn(),
  /** what the error tracker was told, each as where, line, level and tags */
  told: [] as unknown[][],
}));

vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }));
vi.mock('@/lib/editor/router', () => ({ editorFor: async () => state.model }));
vi.mock('@/lib/editor/story-hook', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/editor/story-hook')>()),
  writeStoryHook: state.write,
}));
vi.mock('@/lib/templates/content-repost/engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/templates/content-repost/engine')>()),
  askForClip: state.clip,
}));

const { writeLinesFor, WRITE_BUDGET_MS, WRITER_BUSY_WAIT_MS } = await import('./hooks');

/**
 * A run's lines written with no page open (ADR-141 #3, ADR-139 #4, ADR-152), clips or stories: the writer hears each
 * one's small copy in turn; one with no writer, no small copy, or a writer that refuses gets the plain line (an empty
 * hook); a busy writer is waited on once; and the writing stops at its budget, the rest taking the plain line. Every
 * line carries its clip's length, which sizes the burn's plan.
 */

const DOOR = { baseUrl: 'https://n8n.shop.example.com', runKey: 'k' };
const story = (n: number, preview = true) => ({ n, seconds: 30, bytes: 1000, checks: [], preview });
const stream = () => new ReadableStream<Uint8Array>({ start: (c) => (c.enqueue(new Uint8Array([1, 2, 3])), c.close()) });
const hook = (line: string, destination = 'التكملة في الجاية') => ({ ok: true, value: { hook: line, destination, language: 'ar', held: null, by: null, usage: { input: 0, output: 0 } } });

function clock(start = 0) {
  let now = start;
  return { now: () => now, wait: vi.fn(async (ms: number) => void (now += ms)), advance: (ms: number) => void (now += ms) };
}

beforeEach(() => {
  state.model = { name: 'writer' };
  state.write.mockReset();
  state.clip.mockReset();
  state.clip.mockImplementation(async () => ({ ok: true, value: { body: stream(), length: 3 } }));
});

describe('writeLinesFor', () => {
  it('asks the writer for each story in order, its small copy alone, and hands each line with where it sends the viewer', async () => {
    state.write.mockResolvedValueOnce(hook('سطر أول')).mockResolvedValueOnce(hook('سطر تاني', 'الحلقة كاملة بالقناة'));
    const out = await writeLinesFor('org', DOOR, 'run-1', [story(2), story(1)], 'passage', clock());
    expect(out).toEqual({
      written: 2,
      lines: [
        { n: 1, hook: 'سطر أول', destination: 'التكملة في الجاية', seconds: 30 },
        { n: 2, hook: 'سطر تاني', destination: 'الحلقة كاملة بالقناة', seconds: 30 },
      ],
    });
    expect(state.clip.mock.calls.map((call) => call[2])).toEqual(['clip-1-preview.mp4', 'clip-2-preview.mp4']);
  });

  it('writes a clips run’s lines too, each clip told it is a clip and sent to the full video it was cut from', async () => {
    state.model = null;
    const out = await writeLinesFor('org', DOOR, 'run-1', [{ ...story(1), seconds: 74 }, story(2)], 'clips', clock());
    expect(out).toEqual({
      written: 0,
      lines: [
        { n: 1, hook: '', destination: 'الحلقة كاملة بالقناة', seconds: 74 },
        { n: 2, hook: '', destination: 'الحلقة كاملة بالقناة', seconds: 30 },
      ],
    });
    state.model = { name: 'writer' };
    state.write.mockResolvedValueOnce(hook('سطر', 'الحلقة كاملة بالقناة'));
    await writeLinesFor('org', DOOR, 'run-1', [story(1)], 'clips', clock());
    expect(state.write.mock.calls[0]?.[1]).toMatchObject({ place: { kind: 'clip' } });
  });

  it('asks the writer nothing for a story whose render drew its line, and keeps the others’ places among all of them', async () => {
    state.write.mockResolvedValue(hook('سطر'));
    const out = await writeLinesFor('org', DOOR, 'run-1', [story(1), story(2), { ...story(3), hooked: true as const }], 'passage', clock());
    expect(out.lines.map((line) => line.n)).toEqual([1, 2]);
    expect(out.written).toBe(2);
    expect(state.clip.mock.calls.map((call) => call[2])).toEqual(['clip-1-preview.mp4', 'clip-2-preview.mp4']);
    expect(state.write.mock.calls.map((call) => call[1].place)).toEqual([
      { kind: 'part', n: 1, of: 3 },
      { kind: 'part', n: 2, of: 3 },
    ]);
  });

  it('hands the burn exactly one line when seven of eight stories were drawn', async () => {
    state.model = null;
    const made = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => (n === 5 ? story(n) : { ...story(n), hooked: true as const }));
    const out = await writeLinesFor('org', DOOR, 'run-1', made, 'passage', clock());
    expect(out.lines).toEqual([{ n: 5, hook: '', destination: 'التكملة في الجاية', seconds: 30 }]);
  });

  it('gives every story the plain line when the organisation has no writer, asking the engine nothing', async () => {
    state.model = null;
    const out = await writeLinesFor('org', DOOR, 'run-1', [story(1), story(2)], 'highlights', clock());
    expect(out.written).toBe(0);
    expect(out.lines.map((line) => line.hook)).toEqual(['', '']);
    expect(out.lines[0]?.destination).toBe('الحلقة كاملة بالقناة');
    expect(state.clip).not.toHaveBeenCalled();
  });

  it('gives a story with no small copy, or one the engine cannot hand, the plain line', async () => {
    state.clip.mockResolvedValueOnce({ ok: false, error: { kind: 'unreachable', detail: 'down' } });
    const out = await writeLinesFor('org', DOOR, 'run-1', [story(1), story(2, false)], 'highlights', clock());
    expect(out.lines.map((line) => line.hook)).toEqual(['', '']);
    expect(state.write).not.toHaveBeenCalled();
  });

  it('waits once for a busy writer, then gives the plain line; any other refusal gives it at once, and each is told', async () => {
    state.told = [];
    const time = clock();
    state.write
      .mockResolvedValueOnce({ ok: false, error: { kind: 'limit', detail: 'busy' } })
      .mockResolvedValueOnce({ ok: false, error: { kind: 'limit', detail: 'busy' } })
      .mockResolvedValueOnce({ ok: false, error: { kind: 'unauthorized', detail: 'bad key' } });
    const out = await writeLinesFor('org', DOOR, 'run-1', [story(1), story(2)], 'highlights', time);
    expect(out.lines.map((line) => line.hook)).toEqual(['', '']);
    expect(time.wait.mock.calls).toEqual([[WRITER_BUSY_WAIT_MS]]);
    expect(state.write).toHaveBeenCalledTimes(3);
    expect(state.told).toEqual([
      ['writer.refused', expect.stringContaining('limit: busy'), 'warning', { kind: 'limit' }],
      ['writer.refused', expect.stringContaining('unauthorized: bad key'), 'error', { kind: 'unauthorized' }],
    ]);
  });

  it('stops writing at its budget: the stories left take the plain line', async () => {
    const time = clock();
    state.write.mockImplementation(async () => {
      time.advance(WRITE_BUDGET_MS + 1);
      return hook('سطر');
    });
    const out = await writeLinesFor('org', DOOR, 'run-1', [story(1), story(2), story(3)], 'highlights', time);
    expect(out.lines.map((line) => line.hook)).toEqual(['سطر', '', '']);
    expect(state.write).toHaveBeenCalledTimes(1);
  });

  it('gives the plain line, never an empty hook with the writer’s destination, when the room held the writer’s line', async () => {
    state.write.mockResolvedValueOnce({ ok: true, value: { hook: null, destination: 'الحلقة كاملة بالقناة', language: 'ar', held: 'insult', by: null, usage: { input: 0, output: 0 } } });
    const out = await writeLinesFor('org', DOOR, 'run-1', [story(1)], 'highlights', clock());
    expect(out).toEqual({ written: 0, lines: [{ n: 1, hook: '', destination: 'الحلقة كاملة بالقناة', seconds: 30 }] });
  });
});
