import { describe, expect, it } from 'vitest';

import { base64Of, ClipEndedEarly, clipForm, partsFailure, partsOf } from './clip-bytes';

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

describe('partsFailure', () => {
  it('reads a clip that ended early as malformed, and anything else as the network’s', () => {
    expect(partsFailure(new ClipEndedEarly())).toMatchObject({ kind: 'malformed' });
    expect(partsFailure(new TypeError('network connection lost'))).toEqual({ kind: 'unreachable', detail: 'network connection lost' });
    expect(partsFailure('no error object')).toEqual({ kind: 'unreachable', detail: 'upload failed' });
  });
});
