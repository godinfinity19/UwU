import { describe, expect, it, vi } from 'vitest';

import type { Listener } from '@/lib/transcription/workers-ai';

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

const { answerWords } = await import('./words');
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

  it('refuses in one word when the recogniser does not answer, and tells the tracker', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.told = [];
    const failed: Listener = async () => ({ ok: false, error: { kind: 'failed', detail: 'AiError: 3010' } });
    expect(await answerWords(ask(MP3), PASS, failed)).toEqual({ status: 502, body: { refused: 'model' } });
    const missing: Listener = async () => ({ ok: false, error: { kind: 'missing' } });
    expect(await answerWords(ask(MP3), PASS, missing)).toEqual({ status: 503, body: { refused: 'listener' } });
    expect(state.told).toEqual([
      { where: 'engine-model.words', level: 'error' },
      { where: 'engine-model.words', level: 'error' },
    ]);
  });
});
