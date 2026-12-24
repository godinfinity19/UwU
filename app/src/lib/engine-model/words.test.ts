import { describe, expect, it, vi } from 'vitest';

import workflow from '@/lib/templates/content-repost/n8n-workflow.json';
import type { Listened, Listener } from '@/lib/transcription/workers-ai';

/**
 * A chunk's words, the gateway's fourth shape (ADR-173, plan section 5.6): one stretch of a video's sound, cut by the
 * media service as MP3, heard by the recogniser on the platform's account. What is promised: only an MP3 within the
 * gateway's bound is heard; the words come back in the media service's shape under the chunk's number; what it cost is
 * in the log under the run's pass; and a recogniser that does not answer is told to the tracker.
 */

const state = vi.hoisted(() => ({ told: [] as { where: string; level: string }[] }));
vi.mock('@/lib/observability/server', () => ({
  reportServerTrouble: (where: string, _line: string, level: string) => {
    state.told.push({ where, level });
  },
}));

const { answerWords, HEARING_PATIENCE } = await import('./words');
const { SOUND_MAX_BYTES } = await import('./answer');

const PASS = { v: 1, org: '11111111-1111-4111-8111-111111111111', connection: '33333333-3333-4333-8333-333333333333', id: '44444444-4444-4444-8444-444444444444', exp: 0 } as const;
/** An MP3 as ffmpeg writes one: an ID3 tag first. */
const MP3 = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 0xff, 0xfb, 0x90]);
/** An MP3 with no tag: a frame's sync word first. */
const BARE_MP3 = new Uint8Array([0xff, 0xfb, 0x90, 0x64, 0, 0, 0, 0]);
const OGG = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 2, ...new Array<number>(26).fill(0)]);

function ask(sound: Uint8Array | null, n: string | null = '2'): FormData {
  const form = new FormData();
  form.set('shape', 'words');
  if (n !== null) form.set('n', n);
  if (sound) form.set('sound', new Blob([sound], { type: 'audio/mpeg' }), 'hear-2.mp3');
  return form;
}

const heard: Listener = async () => ({ ok: true, value: { seconds: 604.2, words: [{ w: ' أهلا', t0: 0.32, t1: 0.81 }] } });

/** What Cloudflare says when the shared model is full (Workers AI errors, 3040, read 2026-12-24). */
const BUSY: Listened = { ok: false, error: { kind: 'failed', detail: 'AiError: 3040: Capacity temporarily exceeded, please try again.' } };

/** A recogniser that gives these answers, one a try. */
const listenerOf = (...answers: Listened[]) => vi.fn<Listener>(async () => answers.shift() ?? BUSY);

/** A clock that keeps each wait instead of waiting it, with chance held in the middle. */
function clockOf() {
  let at = 1_000_000;
  const waits: number[] = [];
  return {
    waits,
    spend: (ms: number) => void (at += ms),
    now: () => at,
    pause: async (ms: number) => {
      waits.push(ms);
      at += ms;
    },
    random: () => 0.5,
  };
}

describe('answerWords', () => {
  it('hears a chunk and answers its words under its number, with what was heard and what it cost in the log', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const listener = vi.fn(heard);
    expect(await answerWords(ask(MP3), PASS, listener)).toEqual({ status: 200, body: { n: 2, seconds: 604.2, words: [{ w: ' أهلا', t0: 0.32, t1: 0.81 }] } });
    expect(listener).toHaveBeenCalledWith(MP3);
    expect(String(warn.mock.calls[0]?.[0])).toContain(PASS.id);
    expect(String(warn.mock.calls[0]?.[0])).toContain('604.2 s');
    expect(String(warn.mock.calls[0]?.[0])).toContain('$0.005166');
    expect(await answerWords(ask(BARE_MP3), PASS, listener)).toMatchObject({ status: 200 });
    warn.mockRestore();
  });

  it('hears nothing that is not one MP3 within the bound, or not a chunk’s number', async () => {
    const listener = vi.fn(heard);
    for (const sound of [null, OGG, new Uint8Array(SOUND_MAX_BYTES + 1).fill(0xff)]) {
      expect(await answerWords(ask(sound), PASS, listener)).toEqual({ status: 400, body: { refused: 'sound' } });
    }
    for (const n of [null, '0', '1000', 'x', '1.5']) {
      expect(await answerWords(ask(MP3, n), PASS, listener)).toEqual({ status: 400, body: { refused: 'chunk' } });
    }
    expect(listener).not.toHaveBeenCalled();
  });

  it('asks again when the recogniser was too busy, and answers what it heard then', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    state.told = [];
    const clock = clockOf();
    const listener = listenerOf(BUSY, BUSY, { ok: true, value: { seconds: 604, words: [{ w: 'hi', t0: 1, t1: 2 }] } });
    expect(await answerWords(ask(MP3, '4'), PASS, listener, clock)).toEqual({ status: 200, body: { n: 4, seconds: 604, words: [{ w: 'hi', t0: 1, t1: 2 }] } });
    expect(listener).toHaveBeenCalledTimes(3);
    // half of each wait is fixed and half is chance, so the chunks of one run do not come back together
    expect(clock.waits).toEqual([1_500, 6_000]);
    expect(state.told).toEqual([]);
    const lines = warn.mock.calls.map(([line]) => String(line));
    expect(lines.slice(0, 2).every((line) => line.includes('chunk 4') && line.includes(PASS.id) && line.includes('3040'))).toBe(true);
    warn.mockRestore();
  });

  it('gives up after the third try, and tells the tracker once', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.told = [];
    const listener = listenerOf(BUSY, BUSY, BUSY, BUSY);
    expect(await answerWords(ask(MP3), PASS, listener, clockOf())).toEqual({ status: 502, body: { refused: 'model' } });
    expect(listener).toHaveBeenCalledTimes(3);
    expect(state.told).toEqual([{ where: 'engine-model.words', level: 'error' }]);
  });

  it('starts no try whose answer the workflow would no longer wait for', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const clock = clockOf();
    const slow = vi.fn<Listener>(async () => {
      clock.spend(HEARING_PATIENCE.lastStartMs);
      return BUSY;
    });
    expect(await answerWords(ask(MP3), PASS, slow, clock)).toEqual({ status: 502, body: { refused: 'model' } });
    expect(slow).toHaveBeenCalledTimes(1);
    expect(clock.waits).toEqual([]);
  });

  it('leaves the last try two minutes before the workflow stops waiting', () => {
    const node = workflow.nodes.find(({ name }) => name === 'Hear the chunk');
    const waits = (node?.parameters as { options?: { timeout?: number } } | undefined)?.options?.timeout ?? 0;
    expect(waits - HEARING_PATIENCE.lastStartMs).toBeGreaterThanOrEqual(120_000);
  });

  it('refuses in one word, asked once, what another ask would not change, and tells the tracker', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.told = [];
    const missing = listenerOf({ ok: false, error: { kind: 'missing' } });
    expect(await answerWords(ask(MP3), PASS, missing, clockOf())).toEqual({ status: 503, body: { refused: 'listener' } });
    // it answered, and was paid for: an answer that is not its schema is the same the next time
    const malformed = listenerOf({ ok: false, error: { kind: 'malformed' } });
    expect(await answerWords(ask(MP3), PASS, malformed, clockOf())).toEqual({ status: 502, body: { refused: 'model' } });
    expect([missing, malformed].map((listener) => listener.mock.calls.length)).toEqual([1, 1]);
    expect(state.told).toEqual([
      { where: 'engine-model.words', level: 'error' },
      { where: 'engine-model.words', level: 'error' },
    ]);
  });
});
