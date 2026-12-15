import { describe, expect, it } from 'vitest';

import { chooseCoverMoment, COVER_RULES_VERSION, paintCinematicCover } from './cover';
import type { EditorAsk, EditorError, EditorModel, EditorResult, PaintAsk, Painted } from './port';

/**
 * The room's cover, against a seat that answers from a script: what each model is handed and told, and the rule the
 * room keeps itself, that a cover nobody compared with its frame never comes back.
 */

const CLIP = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]);
const FRAME = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1]);
const COVER_A = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 2]);
const COVER_B = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 3]);

type Seat = { readonly model: EditorModel; readonly asks: EditorAsk[]; readonly paints: PaintAsk[] };

const isError = (value: unknown): value is EditorError => typeof value === 'object' && value !== null && 'kind' in value && 'detail' in value;

/** A seat that answers its asks and paints from two scripts, in order, and keeps what it was handed. */
function seat(answers: unknown[], pictures: (Uint8Array | EditorError)[] = [], options: { readonly hears?: boolean; readonly paints?: boolean } = {}): Seat {
  const asks: EditorAsk[] = [];
  const paints: PaintAsk[] = [];
  const model: EditorModel = {
    provider: 'gemini',
    hears: options.hears ?? true,
    ask: async (ask) => {
      asks.push(ask);
      const next = answers.shift();
      return isError(next) ? { ok: false, error: next } : { ok: true, value: { json: next, model: `${ask.role}-model`, usage: { input: 10, output: 2 } } };
    },
  };
  const paint = async (ask: PaintAsk): Promise<EditorResult<Painted>> => {
    paints.push(ask);
    const next = pictures.shift();
    if (next === undefined) throw new Error('the painter was asked more often than the script allows');
    return isError(next) ? { ok: false, error: next } : { ok: true, value: { bytes: next, type: 'image/jpeg', model: 'painter-model' } };
  };
  return { asks, paints, model: options.paints === false ? model : { ...model, paint } };
}

const passed = { same: true, distorted: false, words: false, why: 'ok' };

describe('choosing the moment a cover is painted from', () => {
  it('lets the review model watch the clip alone, told its length, and reads the moment in milliseconds', async () => {
    const s = seat([{ at: 12.4, face: true, smiling: true, why: 'a broad smile' }]);
    const result = await chooseCoverMoment(s.model, { clip: CLIP, seconds: 64 });
    expect(result).toEqual({ ok: true, value: { atMs: 12_400, face: true, smiling: true, usage: { input: 10, output: 2 } } });
    expect(s.asks[0]?.role).toBe('review');
    expect(s.asks[0]?.parts).toEqual([{ kind: 'clip', bytes: CLIP }]);
    expect(s.asks[0]?.instructions).toContain('64.0 seconds');
  });

  it('keeps the moment off the very last instant, and never says a smile where there is no face', async () => {
    const s = seat([{ at: 64.3, face: false, smiling: true, why: 'nobody is in view' }]);
    const result = await chooseCoverMoment(s.model, { clip: CLIP, seconds: 64 });
    expect(result.ok ? result.value : null).toMatchObject({ atMs: 63_750, face: false, smiling: false });
  });

  it('asks once more for a moment past the clip, then refuses it', async () => {
    const s = seat([{ at: 90, face: true, smiling: true, why: 'x' }, { at: 91, face: true, smiling: true, why: 'x' }]);
    const result = await chooseCoverMoment(s.model, { clip: CLIP, seconds: 64 });
    expect(result.ok ? null : result.error.kind).toBe('malformed');
    expect(s.asks).toHaveLength(2);
  });

  it('asks nothing of a seat that cannot watch a clip, or for a clip with nothing in it', async () => {
    const deaf = seat([], [], { hears: false });
    expect((await chooseCoverMoment(deaf.model, { clip: CLIP, seconds: 64 })).ok).toBe(false);
    const empty = seat([]);
    expect((await chooseCoverMoment(empty.model, { clip: new Uint8Array(), seconds: 64 })).ok).toBe(false);
    expect([...deaf.asks, ...empty.asks]).toEqual([]);
  });
});

describe('painting a cinematic cover from the frame', () => {
  it('tells the painter to keep every face before anything else, and hands back a cover a second model compared with the frame', async () => {
    const s = seat([passed], [COVER_A]);
    const result = await paintCinematicCover(s.model, { frame: FRAME, type: 'image/jpeg' });
    expect(result).toEqual({ ok: true, value: { ok: true, bytes: COVER_A, type: 'image/jpeg', painter: 'painter-model', reviewer: 'review-model', rules: COVER_RULES_VERSION, paintings: 1 } });
    const brief = s.paints[0]?.instructions ?? '';
    expect(brief.indexOf('KEEP EVERY FACE')).toBeGreaterThanOrEqual(0);
    expect(brief.indexOf('KEEP EVERY FACE')).toBeLessThan(brief.indexOf('THE COVER'));
    expect(s.paints[0]?.parts).toEqual([{ kind: 'picture', bytes: FRAME, type: 'image/jpeg' }]);
    expect(s.paints[0]?.aspect).toBe('9:16');
    expect(s.asks[0]?.role).toBe('review');
    expect(s.asks[0]?.parts).toEqual([
      { kind: 'text', text: 'THE FRAME:' },
      { kind: 'picture', bytes: FRAME, type: 'image/jpeg' },
      { kind: 'text', text: 'THE COVER:' },
      { kind: 'picture', bytes: COVER_A, type: 'image/jpeg' },
    ]);
  });

  it('paints once more, told why, when the first cover is sent back', async () => {
    const s = seat([{ same: false, distorted: false, words: false, why: 'the jaw is narrower' }, passed], [COVER_A, COVER_B]);
    const result = await paintCinematicCover(s.model, { frame: FRAME, type: 'image/jpeg' });
    expect(result.ok && result.value.ok ? result.value.bytes : null).toEqual(COVER_B);
    expect(result.ok ? result.value.paintings : null).toBe(2); // what a cover cost is read from the log by its paintings (W-187)
    expect(s.paints[1]?.instructions).toContain('the jaw is narrower');
  });

  it('holds the cover when it is sent back twice, whatever for, and paints no third', async () => {
    const s = seat([{ same: true, distorted: true, words: false, why: 'an extra finger' }, { same: true, distorted: false, words: true, why: 'a caption appeared' }], [COVER_A, COVER_B]);
    const result = await paintCinematicCover(s.model, { frame: FRAME, type: 'image/jpeg' });
    expect(result).toEqual({ ok: true, value: { ok: false, held: 'likeness', why: 'a caption appeared', paintings: 2 } });
    expect(s.paints).toHaveLength(2);
  });

  it('hands back no cover the second model could not read, and the painter\'s own refusal as it came', async () => {
    const unread = seat([{ kind: 'unavailable', detail: 'overloaded' }], [COVER_A]);
    const read = await paintCinematicCover(unread.model, { frame: FRAME, type: 'image/jpeg' });
    expect(read.ok ? null : read.error.kind).toBe('unavailable');
    const refused = seat([], [{ kind: 'blocked', code: 'image_safety', detail: 'no' }]);
    const painted = await paintCinematicCover(refused.model, { frame: FRAME, type: 'image/jpeg' });
    expect(painted.ok ? null : painted.error.kind).toBe('blocked');
    expect(refused.asks).toEqual([]);
  });

  it('asks nothing of a seat that cannot paint', async () => {
    const s = seat([], [], { paints: false });
    const result = await paintCinematicCover(s.model, { frame: FRAME, type: 'image/jpeg' });
    expect(result.ok ? null : result.error.kind).toBe('forbidden');
    expect(s.asks).toEqual([]);
  });
});
