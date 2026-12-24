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
vi.mock('@/lib/editor/write-words', () => ({ writeClipWords: state.write }));
vi.mock('@/lib/templates/content-repost/engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/templates/content-repost/engine')>()),
  askForClip: state.clip,
}));

const { writeClipsFor, CLIP_WRITE_BUDGET_MS, CLIP_WRITER_BUSY_WAIT_MS } = await import('./clip-words');

/**
 * A clips run's words written with no page open (ADR-143, ADR-139 #4): the writer hears each clip's small copy in
 * turn, for the platforms its clips go to (never TikTok, whose draft carries no words of ours); a clip with no writer,
 * no small copy, or a writer that refuses gets nothing, so the pipeline lays our plain words and the clip waits for a
 * person; a busy writer is waited on once; and the writing stops at its budget.
 */

const DOOR = { baseUrl: 'https://n8n.shop.example.com', runKey: 'k' };
const made = (n: number, preview = true) => ({ n, seconds: 60, bytes: 1000, checks: [], preview });
const stream = () => new ReadableStream<Uint8Array>({ start: (c) => (c.enqueue(new Uint8Array([1, 2, 3])), c.close()) });
const outcome = (text: string) => ({
  ok: true,
  value: {
    words: { instagram: { title: null, text, tags: ['podcast'], alt: null } },
    held: {},
    language: 'ar-EG',
    sensitive: [],
    by: { provider: 'gemini', writer: 'w', reviewer: 'r', rules: '1' },
    usage: { input: 0, output: 0 },
  },
});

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

describe('writeClipsFor', () => {
  it('asks the writer for each clip in order, its small copy alone, for the platforms its clips go to but TikTok', async () => {
    state.write.mockResolvedValueOnce(outcome('First')).mockResolvedValueOnce(outcome('Second'));
    const out = await writeClipsFor('org', DOOR, 'run-1', [made(2), made(1)], ['instagram', 'tiktok'], clock());
    expect(out.written).toBe(2);
    expect(out.byClip.get(1)?.words.instagram?.text).toBe('First');
    expect(out.byClip.get(2)?.words.instagram?.text).toBe('Second');
    expect(state.clip.mock.calls.map((call) => call[2])).toEqual(['clip-1-preview.mp4', 'clip-2-preview.mp4']);
    expect(state.write.mock.calls[0]?.[1]).toMatchObject({ platforms: ['instagram'] });
  });

  it('writes nothing when the organisation has no writer, asking the engine nothing', async () => {
    state.model = null;
    const out = await writeClipsFor('org', DOOR, 'run-1', [made(1)], ['instagram'], clock());
    expect(out).toMatchObject({ written: 0 });
    expect(out.byClip.get(1)).toBeNull();
    expect(state.clip).not.toHaveBeenCalled();
  });

  it('writes nothing when every destination is TikTok, whose draft carries no words of ours', async () => {
    const out = await writeClipsFor('org', DOOR, 'run-1', [made(1)], ['tiktok'], clock());
    expect(out.byClip.get(1)).toBeNull();
    expect(state.write).not.toHaveBeenCalled();
  });

  it('gives a clip with no small copy, or one the writer refuses, nothing, and still writes the others', async () => {
    state.write.mockResolvedValueOnce({ ok: false, error: { kind: 'blocked', status: 400, message: 'no' } }).mockResolvedValueOnce(outcome('Third'));
    const out = await writeClipsFor('org', DOOR, 'run-1', [made(1), made(2, false), made(3)], ['instagram'], clock());
    expect(out.byClip.get(1)).toBeNull();
    expect(out.byClip.get(2)).toBeNull();
    expect(out.byClip.get(3)?.words.instagram?.text).toBe('Third');
    expect(out.written).toBe(1);
  });

  it('waits once on a busy writer and asks again', async () => {
    const time = clock();
    state.write.mockResolvedValueOnce({ ok: false, error: { kind: 'limit', status: 429, message: 'busy' } }).mockResolvedValueOnce(outcome('After a wait'));
    const out = await writeClipsFor('org', DOOR, 'run-1', [made(1)], ['instagram'], time);
    expect(time.wait).toHaveBeenCalledWith(CLIP_WRITER_BUSY_WAIT_MS);
    expect(out.byClip.get(1)?.words.instagram?.text).toBe('After a wait');
  });

  it('tells a writer that refused, once it is not asked again', async () => {
    state.told = [];
    state.write.mockResolvedValueOnce({ ok: false, error: { kind: 'billing', detail: 'no credit' } });
    const out = await writeClipsFor('org', DOOR, 'run-1', [made(1)], ['instagram'], clock());
    expect(out.byClip.get(1)).toBeNull();
    expect(state.told).toEqual([['writer.refused', expect.stringContaining('billing: no credit'), 'error', { kind: 'billing' }]]);
  });

  it('stops at its budget: the clips left get nothing', async () => {
    const time = clock();
    state.write.mockImplementation(async () => {
      time.advance(CLIP_WRITE_BUDGET_MS + 1);
      return outcome('Only one');
    });
    const out = await writeClipsFor('org', DOOR, 'run-1', [made(1), made(2)], ['instagram'], time);
    expect(out.byClip.get(1)?.words.instagram?.text).toBe('Only one');
    expect(out.byClip.get(2)).toBeNull();
  });
});
