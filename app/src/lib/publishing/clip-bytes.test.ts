import { describe, expect, it, vi } from 'vitest';

import { byteAt, drained, ENGINE_LOST, patternedClip } from '@/test/patterned-clip';

import {
  base64Of,
  ClipEndedEarly,
  clipForm,
  endedAfter,
  partReader,
  partsFailure,
  partsOf,
  REQUEST_BYTES_MAX,
  sendResumable,
  StretchEnded,
  type ClipBytes,
  type StretchAnswer,
} from './clip-bytes';

/**
 * A clip read in parts (ADR-118, ADR-119): the parts come out at exactly their sizes however the engine's stream cuts
 * its pieces, and a clip that ends before its declared length stops the upload as the engine's fault, never the
 * network's, which is what every uploader that sends parts reads it as.
 */

const bytes = (length: number): Uint8Array => Uint8Array.from({ length }, (_, i) => i % 251);

/** A clip's stream in uneven pieces, as an engine's would be. */
const clipOf = (data: Uint8Array, declared = data.length) => ({
  body: new ReadableStream<Uint8Array>({
    start(controller) {
      for (let at = 0; at < data.length; at += 5) controller.enqueue(data.slice(at, at + 5));
      controller.close();
    },
  }),
  length: declared,
});

describe('partsOf', () => {
  it('hands out each part at exactly its size, in order', async () => {
    const data = bytes(23);
    const parts: Uint8Array[] = [];
    for await (const part of partsOf(clipOf(data), [8, 8, 7])) parts.push(part);
    expect(parts.map((part) => part.length)).toEqual([8, 8, 7]);
    expect(Uint8Array.from(parts.flatMap((part) => [...part]))).toEqual(data);
  });

  it('stops with the engine’s fault when the clip ends before its declared length', async () => {
    const read = async () => {
      for await (const part of partsOf(clipOf(bytes(10), 16), [8, 8])) expect(part.length).toBe(8);
    };
    await expect(read()).rejects.toBeInstanceOf(ClipEndedEarly);
  });
});

describe('partReader', () => {
  it('hands out each part at the size named when it is read, in order', async () => {
    const data = bytes(23);
    const parts = partReader(clipOf(data));
    const read = [await parts.read(3), await parts.read(11), await parts.read(9)];
    await parts.close();
    expect(read.map((part) => part.length)).toEqual([3, 11, 9]);
    expect(Uint8Array.from(read.flatMap((part) => [...part]))).toEqual(data);
  });

  it('stops with the engine’s fault when the clip ends before a part is whole', async () => {
    const parts = partReader(clipOf(bytes(10), 16));
    expect((await parts.read(8)).length).toBe(8);
    await expect(parts.read(8)).rejects.toBeInstanceOf(ClipEndedEarly);
    await parts.close();
  });

  it('lets the engine’s stream go once it is closed, so its read ends now', async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]));
      },
      cancel() {
        cancelled = true;
      },
    });
    const parts = partReader({ body, length: 10 });
    await parts.read(1);
    await parts.close();
    expect(cancelled).toBe(true);
  });
});

describe('clipForm', () => {
  it('streams every field, then the clip as the form’s last field, as a form reader reads it', async () => {
    const data = bytes(23);
    const form = clipForm({ key: 'uploads/1:video:2', policy: 'eyJ=' }, clipOf(data), 'clip.mp4');
    if (!form) throw new Error('no form');
    const parsed = await new Response(form.body, { headers: { 'content-type': form.type } }).formData();
    expect(parsed.get('key')).toBe('uploads/1:video:2');
    expect(parsed.get('policy')).toBe('eyJ=');
    const file = parsed.get('file') as File;
    expect(file.name).toBe('clip.mp4');
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(data);
  });

  it('writes no form whose head a field would break', () => {
    expect(clipForm({ key: 'a"b' }, clipOf(bytes(4)), 'clip.mp4')).toBeNull();
    expect(clipForm({ 'x\r\nInjected': 'v' }, clipOf(bytes(4)), 'clip.mp4')).toBeNull();
  });
});

describe('base64Of', () => {
  it('encodes past the size one call could take', () => {
    const big = bytes(300_000);
    expect(base64Of(big)).toBe(Buffer.from(big).toString('base64'));
  });
});

/**
 * A clip sent to a resumable upload (BUG-61): one request from a Worker carries about 100 MiB at most, and every
 * Instagram and YouTube upload of a clip past it was cut 10 to 17 seconds in. A clip that fits goes in one request
 * as before; a larger one in stretches, each streamed and never held, each sent only once the platform holds every
 * byte before it.
 */
describe('sendResumable', () => {
  const MAX = REQUEST_BYTES_MAX;
  type Seen = { readonly from: number; readonly length: number; readonly bytes: number; readonly first?: number; readonly last?: number };

  /** A platform that reads each stretch to its end, holds every byte it read, and answers once it has the clip. */
  function platform(total: number, seen: Seen[]) {
    return async (stretch: { body: ReadableStream<Uint8Array>; length: number }, from: number): Promise<StretchAnswer<string>> => {
      const read = await drained(stretch.body);
      seen.push({ from, length: stretch.length, ...read });
      const end = from + stretch.length;
      return end === total ? { kind: 'done', value: 'video-1' } : { kind: 'kept', kept: end };
    };
  }

  it('keeps a request under 100 MB, in whole steps of 256 KiB, and past the largest clip measured going up in one', () => {
    expect(MAX).toBeLessThan(100_000_000);
    expect(MAX % (256 * 1024)).toBe(0);
    // run 181's clip 2 went to Instagram in one request on 2026-12-05: a clip that went in one still does
    expect(MAX).toBeGreaterThan(97_532_966);
  });

  it('sends a clip that fits in one request as one stretch, from its first byte', async () => {
    const seen: Seen[] = [];
    expect(await sendResumable(patternedClip(10), platform(10, seen))).toEqual({ ok: true, value: 'video-1' });
    expect(seen).toEqual([{ from: 0, length: 10, bytes: 10, first: byteAt(0), last: byteAt(9) }]);
  });

  it('sends a larger clip in stretches of the most one request carries, each from where the last ended, every byte in its place', async () => {
    const total = 2 * MAX + 7;
    const seen: Seen[] = [];
    expect(await sendResumable(patternedClip(total), platform(total, seen))).toEqual({ ok: true, value: 'video-1' });
    expect(seen).toEqual([
      { from: 0, length: MAX, bytes: MAX, first: byteAt(0), last: byteAt(MAX - 1) },
      { from: MAX, length: MAX, bytes: MAX, first: byteAt(MAX), last: byteAt(2 * MAX - 1) },
      { from: 2 * MAX, length: 7, bytes: 7, first: byteAt(2 * MAX), last: byteAt(total - 1) },
    ]);
  });

  it('hands back the platform’s refusal, sends nothing after it and lets the engine’s stream go', async () => {
    const cancel = vi.fn();
    const refusal = { kind: 'rejected', status: 400, code: null, detail: 'Bad video' } as const;
    const send = vi.fn(async (): Promise<StretchAnswer<string>> => ({ kind: 'failed', error: refusal }));
    expect(await sendResumable(patternedClip(MAX + 1, { cancel }), send)).toEqual({ ok: false, error: refusal });
    expect(send).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalled();
  });

  it('stops when the platform holds other than every byte it was sent, and lets the engine’s stream go', async () => {
    const cancel = vi.fn();
    const sent = await sendResumable(patternedClip(MAX + 1, { cancel }), async (stretch) => {
      await drained(stretch.body);
      return { kind: 'kept', kept: 5 };
    });
    expect(sent).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    expect(cancel).toHaveBeenCalled();
  });

  it('stops when the platform says it is finished before the last byte, or holds every byte without saying so', async () => {
    const early = await sendResumable(patternedClip(MAX + 1), async (stretch): Promise<StretchAnswer<string>> => {
      await drained(stretch.body);
      return { kind: 'done', value: 'video-1' };
    });
    expect(early).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    const silent = await sendResumable(patternedClip(10), async (stretch, from): Promise<StretchAnswer<string>> => {
      await drained(stretch.body);
      return { kind: 'kept', kept: from + stretch.length };
    });
    expect(silent).toMatchObject({ ok: false, error: { kind: 'malformed' } });
  });

  it('stops when the platform answers for a stretch it never read', async () => {
    const send = vi.fn(async (_stretch: unknown, from: number): Promise<StretchAnswer<string>> => ({ kind: 'kept', kept: from + MAX }));
    expect(await sendResumable(patternedClip(MAX + 1), send)).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    expect(send).toHaveBeenCalledTimes(1);
  });

  /**
   * A platform that holds less than a stretch it was sent (Meta, after a request that was ended or cut, BUG-61): the
   * clip is read again from the engine up to what the platform holds, those bytes dropped on the way, and the next
   * stretch goes on from there.
   */
  it('reads the clip again and goes on from what the platform holds, when it holds less than a stretch', async () => {
    const total = MAX + 10;
    const seen: Seen[] = [];
    const reopen = vi.fn(async () => patternedClip(total));
    const lossy = async (stretch: ClipBytes, from: number): Promise<StretchAnswer<string>> => {
      seen.push({ from, length: stretch.length, ...(await drained(stretch.body)) });
      const end = from + stretch.length;
      return end === total ? { kind: 'done', value: 'video-1' } : { kind: 'kept', kept: end - 1000 };
    };
    expect(await sendResumable(patternedClip(total), lossy, reopen)).toEqual({ ok: true, value: 'video-1' });
    expect(reopen).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([
      { from: 0, length: MAX, bytes: MAX, first: byteAt(0), last: byteAt(MAX - 1) },
      { from: MAX - 1000, length: 1010, bytes: 1010, first: byteAt(MAX - 1000), last: byteAt(total - 1) },
    ]);
  });

  it('stops without reading the clip again when a stretch moved the platform no further', async () => {
    const reopen = vi.fn(async () => patternedClip(MAX + 10));
    const stuck = async (stretch: ClipBytes): Promise<StretchAnswer<string>> => {
      await drained(stretch.body);
      return { kind: 'kept', kept: 0 };
    };
    expect(await sendResumable(patternedClip(MAX + 10), stuck, reopen)).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    expect(reopen).not.toHaveBeenCalled();
  });

  it('stops when the clip cannot be opened again, or comes back another length, letting the second go', async () => {
    const lossy = async (stretch: ClipBytes, from: number): Promise<StretchAnswer<string>> => {
      await drained(stretch.body);
      return { kind: 'kept', kept: from + 5 };
    };
    expect(await sendResumable(patternedClip(MAX + 10), lossy, async () => null)).toMatchObject({ ok: false, error: { kind: 'unreachable' } });
    const cancel = vi.fn();
    const longer = async () => patternedClip(MAX + 11, { cancel });
    expect(await sendResumable(patternedClip(MAX + 10), lossy, longer)).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    expect(cancel).toHaveBeenCalled();
  });

  it('reads a clip read again that ends before the platform’s count as the engine’s fault', async () => {
    const lossy = async (stretch: ClipBytes, from: number): Promise<StretchAnswer<string>> => {
      await drained(stretch.body);
      return { kind: 'kept', kept: from + 5000 };
    };
    const short = async () => patternedClip(MAX + 10, { endsAt: 100 });
    expect(await sendResumable(patternedClip(MAX + 10), lossy, short)).toEqual({ ok: false, error: { kind: 'malformed', detail: new ClipEndedEarly().message } });
  });

  it('stops after a bounded number of sends when each moves the platform only a little', async () => {
    const total = MAX + 10;
    const creeping = vi.fn(async (stretch: ClipBytes, from: number): Promise<StretchAnswer<string>> => {
      await drained(stretch.body);
      return { kind: 'kept', kept: from + 1 };
    });
    expect(await sendResumable(patternedClip(total), creeping, async () => patternedClip(total))).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    // its two stretches, and three sends that go on from what the platform holds
    expect(creeping).toHaveBeenCalledTimes(5);
  });

  it('reads a clip that ends before its declared length as the engine’s fault, whatever the send made of it', async () => {
    const sent = await sendResumable(patternedClip(20, { endsAt: 12 }), async (stretch): Promise<StretchAnswer<string>> => {
      try {
        await drained(stretch.body);
      } catch {
        return { kind: 'failed', error: { kind: 'unreachable', detail: 'Network connection lost.' } };
      }
      return { kind: 'done', value: 'video-1' };
    });
    expect(sent).toEqual({ ok: false, error: { kind: 'malformed', detail: new ClipEndedEarly().message } });
  });

  /**
   * Where a send was lost on the way, in its words (BUG-61): on 2026-12-17 a clip's Instagram upload ended in
   * `unreachable`, and nothing could say which request, how far into it, or whether the engine or the platform failed.
   */
  it('says which request was lost on the way, how far into it, and how long it ran', async () => {
    const total = MAX + 10;
    const sent = await sendResumable(patternedClip(total), async (stretch, from): Promise<StretchAnswer<string>> => {
      await drained(stretch.body);
      return from === 0 ? { kind: 'kept', kept: MAX } : { kind: 'failed', error: { kind: 'unreachable', detail: 'Network connection lost.' } };
    });
    expect(sent).toEqual({
      ok: false,
      error: {
        kind: 'unreachable',
        detail: expect.stringMatching(new RegExp(`^Network connection lost\\. \\(request 2 from byte ${MAX}: 10 of its 10 bytes read from the engine in \\d+\\.\\d s\\)$`)),
      },
    });
  });

  it('says the engine’s stream failed, and where, when it fails under a request', async () => {
    const failsAt = 3 * 1024 * 1024;
    const sent = await sendResumable(patternedClip(MAX + 10, { failsAt }), async (stretch): Promise<StretchAnswer<string>> => {
      try {
        await drained(stretch.body);
      } catch {
        return { kind: 'failed', error: { kind: 'unreachable', detail: 'Network connection lost.' } };
      }
      return { kind: 'kept', kept: MAX };
    });
    const where = `request 1 from byte 0: ${failsAt} of its ${MAX} bytes read from the engine in \\d+\\.\\d s`;
    expect(sent).toEqual({
      ok: false,
      error: {
        kind: 'unreachable',
        detail: expect.stringMatching(new RegExp(`^The clip’s stream from the engine failed at byte ${failsAt}: ${ENGINE_LOST} \\(${where}\\)$`)),
      },
    });
  });

  it('refuses a clip with no bytes, sending nothing', async () => {
    const send = vi.fn();
    expect(await sendResumable(patternedClip(0), send)).toMatchObject({ ok: false, error: { kind: 'malformed' } });
    expect(send).not.toHaveBeenCalled();
  });
});

/**
 * A request declared to run to the clip's end that carries only a stretch of it (Meta's upload, BUG-61): Meta refuses
 * a request that ends before the file does, and resumes one that was cut, so the request is cut once its stretch has
 * left.
 */
describe('endedAfter', () => {
  it('relays its stretch at the length declared, then fails once the stretch has left, so the request carrying it ends', async () => {
    const ended = endedAfter(patternedClip(10), 25, 0);
    expect(ended.length).toBe(25);
    const reader = ended.body.getReader();
    const relayed: number[] = [];
    const readAll = async () => {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        relayed.push(...value);
      }
    };
    await expect(readAll()).rejects.toBeInstanceOf(StretchEnded);
    expect(relayed).toEqual(Array.from({ length: 10 }, (_, place) => byteAt(place)));
  });

  it('lets the stretch go when the request is let go before the stretch has left', async () => {
    const cancel = vi.fn();
    await endedAfter(patternedClip(10, { cancel }), 25, 0).body.cancel();
    expect(cancel).toHaveBeenCalled();
  });
});

describe('partsFailure', () => {
  it('reads a clip that ended early as malformed, and anything else as the network’s', () => {
    expect(partsFailure(new ClipEndedEarly())).toMatchObject({ kind: 'malformed' });
    expect(partsFailure(new TypeError('network connection lost'))).toEqual({ kind: 'unreachable', detail: 'network connection lost' });
    expect(partsFailure('no error object')).toEqual({ kind: 'unreachable', detail: 'upload failed' });
  });
});
