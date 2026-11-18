import { describe, expect, it } from 'vitest';

import { ClipEndedEarly, partsFailure, partsOf } from './clip-bytes';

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

describe('partsFailure', () => {
  it('reads a clip that ended early as malformed, and anything else as the network’s', () => {
    expect(partsFailure(new ClipEndedEarly())).toMatchObject({ kind: 'malformed' });
    expect(partsFailure(new TypeError('network connection lost'))).toEqual({ kind: 'unreachable', detail: 'network connection lost' });
    expect(partsFailure('no error object')).toEqual({ kind: 'unreachable', detail: 'upload failed' });
  });
});
