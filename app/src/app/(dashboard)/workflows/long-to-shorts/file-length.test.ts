import { describe, expect, it } from 'vitest';

import { readDurationMs } from './file-length';

/* ── a tiny MP4 builder: only the boxes the reader walks ─────────────────── */

const u32 = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u64 = (n: number): number[] => [...u32(Math.floor(n / 2 ** 32)), ...u32(n % 2 ** 32)];
const name = (text: string): number[] => [...text].map((letter) => letter.charCodeAt(0));
const box = (type: string, content: readonly number[] = []): number[] => [...u32(8 + content.length), ...name(type), ...content];

/** `mvhd`, version 0: version and flags, two u32 dates, timescale, duration, and the rest of the box. */
const mvhd = (timescale: number, duration: number): number[] =>
  box('mvhd', [0, 0, 0, 0, ...u32(1), ...u32(2), ...u32(timescale), ...u32(duration), ...new Array<number>(80).fill(0)]);

/** Version 1: two u64 dates, a u32 timescale, a u64 duration. */
const mvhd1 = (timescale: number, duration: number): number[] =>
  box('mvhd', [1, 0, 0, 0, ...u64(1), ...u64(2), ...u32(timescale), ...u64(duration), ...new Array<number>(80).fill(0)]);

const FTYP = box('ftyp', name('isom'));
const MDAT = box('mdat', new Array<number>(5000).fill(7));
const moov = (header: readonly number[]): number[] => box('moov', [...header, ...box('trak', [1, 2, 3, 4])]);

const file = (...parts: (readonly number[])[]): Blob => new Blob([new Uint8Array(parts.flat())]);

/** A file that says how long each piece read from it was. */
function watched(blob: Blob): { readonly file: Blob; readonly read: number[] } {
  const read: number[] = [];
  const slice = (from = 0, to = blob.size): Blob => {
    const part = blob.slice(from, to);
    read.push(part.size);
    return part;
  };
  return { file: { size: blob.size, slice } as Blob, read };
}

describe('readDurationMs', () => {
  it('reads a file whose moov comes first', async () => {
    await expect(readDurationMs(file(FTYP, moov(mvhd(1000, 2_776_000)), MDAT))).resolves.toBe(2_776_000);
  });

  it('reads a file whose moov comes after the media', async () => {
    await expect(readDurationMs(file(FTYP, MDAT, moov(mvhd(600, 27_000))))).resolves.toBe(45_000);
  });

  it('reads a version 1 header, with its 64-bit fields', async () => {
    // a duration past 32 bits, as a long file in a fine timescale has
    await expect(readDurationMs(file(FTYP, moov(mvhd1(10_000_000, 36_000_000_000))))).resolves.toBe(3_600_000);
  });

  it('steps over a box that gives its size in 64 bits', async () => {
    const wide = [...u32(1), ...name('mdat'), ...u64(16 + 4), 9, 9, 9, 9];

    await expect(readDurationMs(file(FTYP, wide, moov(mvhd(1000, 1500))))).resolves.toBe(1500);
  });

  it('takes a size of nought as reaching to the end', async () => {
    const last = [...u32(0), ...name('moov'), ...mvhd(1000, 4000)];

    await expect(readDurationMs(file(FTYP, last))).resolves.toBe(4000);
  });

  it('answers null for a file that is not an MP4', async () => {
    await expect(readDurationMs(file(name('just some words in a text file, nothing more')))).resolves.toBeNull();
    await expect(readDurationMs(new Blob([]))).resolves.toBeNull();
    // a WebM file starts with its own magic number, which reads as a box far larger than the file
    await expect(readDurationMs(file([0x1a, 0x45, 0xdf, 0xa3, 1, 0, 0, 0, 0, 0, 0, 0x1f]))).resolves.toBeNull();
  });

  it('answers null for a truncated file', async () => {
    const whole = [...FTYP, ...moov(mvhd(1000, 9000))];

    // cut inside the movie header: the box says more than the file holds
    await expect(readDurationMs(file(whole.slice(0, FTYP.length + 30)))).resolves.toBeNull();
    // cut inside the media, before any moov
    await expect(readDurationMs(file(FTYP, MDAT.slice(0, 100)))).resolves.toBeNull();
    // a movie header too short for its own fields
    await expect(readDurationMs(file(FTYP, moov(box('mvhd', [0, 0, 0, 0, 1, 2]))))).resolves.toBeNull();
  });

  it('answers null for anything odd', async () => {
    await expect(readDurationMs(file(FTYP, moov(mvhd(0, 9000))))).resolves.toBeNull();
    await expect(readDurationMs(file(FTYP, moov(mvhd(1000, 0))))).resolves.toBeNull();
    await expect(readDurationMs(file(FTYP, moov(mvhd(1000, 0xffffffff))))).resolves.toBeNull();
    const unknown = box('mvhd', [1, 0, 0, 0, ...u64(1), ...u64(2), ...u32(1000), ...new Array<number>(8).fill(255)]);
    await expect(readDurationMs(file(FTYP, moov(unknown)))).resolves.toBeNull();
    await expect(readDurationMs(file(FTYP, moov(box('mvhd', [2, ...new Array<number>(40).fill(1)]))))).resolves.toBeNull();
    // a box smaller than its own header would never be stepped over
    await expect(readDurationMs(file(u32(4), name('free'), moov(mvhd(1000, 1))))).resolves.toBeNull();
    // no movie header inside moov
    await expect(readDurationMs(file(FTYP, box('moov', box('trak'))))).resolves.toBeNull();
  });

  it('walks at most 1000 boxes', async () => {
    const filler = (count: number): number[] => new Array<number[]>(count).fill(box('free')).flat();

    await expect(readDurationMs(file(filler(998), moov(mvhd(1000, 1000))))).resolves.toBe(1000);
    await expect(readDurationMs(file(filler(1000), moov(mvhd(1000, 1000))))).resolves.toBeNull();
  });

  it('reads the headers on the way, and never the media', async () => {
    const { file: seen, read } = watched(file(FTYP, MDAT, moov(mvhd(1000, 8000))));

    await expect(readDurationMs(seen)).resolves.toBe(8000);
    expect(Math.max(...read)).toBeLessThanOrEqual(32);
    expect(read.length).toBeLessThan(8);
  });
});
