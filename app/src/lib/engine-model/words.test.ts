import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import workflow from '@/lib/templates/content-repost/n8n-workflow.json';
import type { Listened, Listener, ListenerError } from '@/lib/transcription/workers-ai';

/**
 * A chunk's words, the gateway's fourth shape (ADR-173, plan section 5.6): one stretch of a video's sound, cut by the
 * media service as MP3, heard by the recogniser on the platform's account. What is promised: only an MP3 within the
 * gateway's bound is heard; the words come back in the media service's shape under the chunk's number; what it cost is
 * in the log under the run's pass; and a recogniser that does not answer is told to the tracker.
 */

type Told = { where: string; line: string; level: string; tags: Record<string, string> };
const state = vi.hoisted(() => ({ told: [] as Told[] }));
vi.mock('@/lib/observability/server', () => ({
  reportServerTrouble: (where: string, line: string, level: string, tags: Record<string, string>) => {
    state.told.push({ where, line, level, tags });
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

type Refusal = Extract<ListenerError, { kind: 'failed' }>;

const refusal = (rest: Partial<Refusal>): Listened => ({ ok: false, error: { kind: 'failed', passing: true, detail: 'refused', ...rest } });

/** What Cloudflare says when the shared model is full (Workers AI errors, 3040, read 2026-12-24). */
const BUSY = refusal({ detail: '3040: Capacity temporarily exceeded, please try again.', status: 429, code: 3040, request: 'req-7' });
/** An answer that lost too many words to be used, as `transcription/answer.ts` says it. */
const MALFORMED: Listened = { ok: false, error: { kind: 'malformed', detail: '6 of 100 words: start: expected number' } };
const HEARD: Listened = { ok: true, value: { seconds: 604, words: [{ w: 'hi', t0: 1, t1: 2 }] } };
const HEARD_BODY = { seconds: 604, words: [{ w: 'hi', t0: 1, t1: 2 }] };

/** A recogniser that gives these answers, one a try, and is busy after them. */
const listenerOf = (...answers: Listened[]) => vi.fn<Listener>(async () => answers.shift() ?? BUSY);

/** A clock that keeps each wait instead of waiting it, with chance held in the middle unless told. */
function clockOf(chance = 0.5) {
  let at = 1_000_000;
  const waits: number[] = [];
  return {
    waits,
    waited: () => waits.reduce((sum, wait) => sum + wait, 0),
    spend: (ms: number) => void (at += ms),
    now: () => at,
    pause: async (ms: number) => {
      waits.push(ms);
      at += ms;
    },
    random: () => chance,
  };
}

/** A recogniser that is busy until the clock has moved this far, then hears. */
function busyFor(ms: number, clock: ReturnType<typeof clockOf>) {
  const from = clock.now();
  return vi.fn<Listener>(async () => (clock.now() - from >= ms ? HEARD : BUSY));
}

beforeEach(() => {
  state.told = [];
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('answerWords', () => {
  it('hears a chunk and answers its words under its number, with what was heard and what it cost in the log', async () => {
    const warn = vi.mocked(console.warn);
    const listener = vi.fn(heard);
    expect(await answerWords(ask(MP3), PASS, listener)).toEqual({ status: 200, body: { n: 2, seconds: 604.2, words: [{ w: ' أهلا', t0: 0.32, t1: 0.81 }] } });
    expect(listener).toHaveBeenCalledWith(MP3);
    expect(String(warn.mock.calls[0]?.[0])).toContain(PASS.id);
    expect(String(warn.mock.calls[0]?.[0])).toContain('604.2 s');
    expect(String(warn.mock.calls[0]?.[0])).toContain('$0.005166');
    expect(await answerWords(ask(BARE_MP3), PASS, listener)).toMatchObject({ status: 200 });
  });

  it('holds the sound once while it is heard: the request it came in lets go of it', async () => {
    const form = ask(MP3);
    let left: FormDataEntryValue | null = 'not asked';
    await answerWords(form, PASS, async (sound) => {
      left = form.get('sound');
      expect(sound).toEqual(MP3);
      return HEARD;
    });
    expect(left).toBeNull();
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

  it.each([15_000, 60_000, 140_000])('hears a chunk the recogniser was too busy for during %i ms, and tells nobody', async (busyMs) => {
    const clock = clockOf();
    expect(await answerWords(ask(MP3, '4'), PASS, busyFor(busyMs, clock), clock)).toEqual({ status: 200, body: { n: 4, ...HEARD_BODY } });
    expect(state.told).toEqual([]);
  });

  it('waits longer after each refusal, up to half a minute, and asks a last time at the end of its patience', async () => {
    const clock = clockOf();
    const listener = listenerOf();
    expect(await answerWords(ask(MP3), PASS, listener, clock)).toEqual({ status: 502, body: { refused: 'model' } });
    expect(clock.waits).toEqual([2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000, 30_000]);
    expect(clock.waited()).toBe(HEARING_PATIENCE.lastStartMs);
    expect(listener).toHaveBeenCalledTimes(9);
  });

  it.each([0, 0.999])('spreads the waits of a run’s chunks by chance (%d), and starts none past its patience', async (chance) => {
    const clock = clockOf(chance);
    await answerWords(ask(MP3), PASS, listenerOf(), clock);
    expect(clock.waits.slice(0, 5)).toEqual([2_000, 4_000, 8_000, 16_000, 30_000].map((wait) => wait * (0.5 + chance)));
    expect(clock.waited()).toBe(HEARING_PATIENCE.lastStartMs);
  });

  it('never asks again before the time a refusal names', async () => {
    const clock = clockOf();
    const listener = listenerOf(refusal({ status: 429, code: 3040, retryAfterMs: 45_000 }), HEARD);
    expect(await answerWords(ask(MP3), PASS, listener, clock)).toMatchObject({ status: 200 });
    expect(clock.waits).toEqual([45_000]);
  });

  it('keeps its own wait when the time a refusal names is shorter', async () => {
    const clock = clockOf();
    await answerWords(ask(MP3), PASS, listenerOf(refusal({ status: 429, code: 3040, retryAfterMs: 100 }), HEARD), clock);
    expect(clock.waits).toEqual([2_000]);
  });

  it('gives up at once when a refusal names a time past its patience', async () => {
    const clock = clockOf();
    const listener = listenerOf(refusal({ status: 429, code: 3040, retryAfterMs: HEARING_PATIENCE.lastStartMs + 1 }), HEARD);
    expect(await answerWords(ask(MP3), PASS, listener, clock)).toEqual({ status: 502, body: { refused: 'model' } });
    expect(clock.waits).toEqual([]);
  });

  it('writes each refusal to the log with what Cloudflare said and its request, so its cause can be read', async () => {
    const clock = clockOf();
    await answerWords(ask(MP3, '4'), PASS, listenerOf(BUSY, HEARD), clock);
    const line = String(vi.mocked(console.warn).mock.calls[0]?.[0]);
    for (const part of ['chunk 4', PASS.id, '3040: Capacity temporarily exceeded', 'status 429', 'req-7', '2000 ms']) expect(line).toContain(part);
  });

  it('tells the tracker once when it gives up: how long it asked, and the status and the code it was refused with', async () => {
    await answerWords(ask(MP3), PASS, listenerOf(), clockOf());
    expect(state.told).toHaveLength(1);
    expect(state.told[0]).toMatchObject({ where: 'engine-model.words', level: 'error', tags: { kind: 'failed', status: '429', code: '3040' } });
    for (const part of ['9 tries', '150 s', 'status 429', '3040']) expect(state.told[0]?.line).toContain(part);
  });

  it('asks again for a chunk answered in a broken shape, since the same sound is answered whole on another try', async () => {
    const clock = clockOf();
    const listener = listenerOf(MALFORMED, MALFORMED, HEARD);
    expect(await answerWords(ask(MP3, '4'), PASS, listener, clock)).toEqual({ status: 200, body: { n: 4, ...HEARD_BODY } });
    expect(clock.waits).toEqual([2_000, 4_000]);
    expect(state.told).toEqual([]);
    expect(String(vi.mocked(console.warn).mock.calls[0]?.[0])).toContain('start: expected number');
  });

  it('tells the tracker what was wrong with an answer that stayed broken', async () => {
    const listener = vi.fn<Listener>(async () => MALFORMED);
    expect(await answerWords(ask(MP3), PASS, listener, clockOf())).toEqual({ status: 502, body: { refused: 'model' } });
    expect(state.told).toHaveLength(1);
    expect(state.told[0]).toMatchObject({ where: 'engine-model.words', level: 'error', tags: { kind: 'malformed' } });
    for (const part of ['9 tries', '6 of 100 words', 'start: expected number']) expect(state.told[0]?.line).toContain(part);
  });

  it('tells the tracker, as a warning, of words dropped from a chunk it heard, and answers the rest', async () => {
    const dropped = '1 of 101 words: start: expected number';
    const listener = listenerOf({ ok: true, value: { ...HEARD_BODY, dropped } });
    expect(await answerWords(ask(MP3), PASS, listener, clockOf())).toEqual({ status: 200, body: { n: 2, ...HEARD_BODY } });
    expect(state.told).toHaveLength(1);
    expect(state.told[0]).toMatchObject({ where: 'engine-model.words', level: 'warning', tags: { kind: 'dropped' } });
    expect(state.told[0]?.line).toContain(dropped);
  });

  it('starts no try whose answer the workflow would no longer wait for', async () => {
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
    const missing = listenerOf({ ok: false, error: { kind: 'missing' } });
    expect(await answerWords(ask(MP3), PASS, missing, clockOf())).toEqual({ status: 503, body: { refused: 'listener' } });
    const lasting = listenerOf(refusal({ passing: false, status: 400, code: 5004 }));
    expect(await answerWords(ask(MP3), PASS, lasting, clockOf())).toEqual({ status: 502, body: { refused: 'model' } });
    expect([missing, lasting].map((listener) => listener.mock.calls.length)).toEqual([1, 1]);
    expect(state.told.map(({ tags }) => tags)).toEqual([{ kind: 'missing' }, { kind: 'failed', status: '400', code: '5004' }]);
  });
});
