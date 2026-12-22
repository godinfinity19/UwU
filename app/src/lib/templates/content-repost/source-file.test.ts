import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { FILE_MAX_BYTES, isStretchOf, nextStretch, STRETCH_MAX_BYTES } from './source-file';

const MIB = 1024 * 1024;
const intakePy = readFileSync(fileURLToPath(new URL('../../../../../addons/media/uwu_media/intake.py', import.meta.url)), 'utf8');

describe('a YouTube video’s own file, sent in stretches (ADR-173)', () => {
  it('carries no more in a stretch, and takes no larger file, than the media service takes', () => {
    expect(intakePy).toMatch(/^STRETCH_MAX_BYTES = 8 \* 1024 \* 1024$/m);
    expect(STRETCH_MAX_BYTES).toBe(8 * MIB);
    expect(intakePy).toMatch(/^FILE_MAX_BYTES = 1 << 40$/m);
    expect(FILE_MAX_BYTES).toBe(2 ** 40);
  });

  it('sends a file of 2 GB in 256 stretches, each where the last one ended, the last one the rest', () => {
    const total = 2048 * MIB + 5;
    const stretches = [];
    for (let at = 0, next = nextStretch(total, 0); next; next = nextStretch(total, at)) {
      expect(next.offset).toBe(at);
      stretches.push(next);
      at += next.length;
    }
    expect(stretches).toHaveLength(257);
    expect(stretches.at(-1)).toEqual({ offset: 2048 * MIB, length: 5 });
    expect(nextStretch(2048 * MIB, 2048 * MIB)).toBeNull();
  });

  it('goes on after a cut from what came in, not from what was sent', () => {
    expect(nextStretch(20 * MIB, 8 * MIB)).toEqual({ offset: 8 * MIB, length: 8 * MIB });
    expect(nextStretch(20 * MIB, 16 * MIB)).toEqual({ offset: 16 * MIB, length: 4 * MIB });
  });

  it('takes only a stretch that can be one', () => {
    expect(isStretchOf(100, 0, 100)).toBe(true);
    expect(isStretchOf(100, 90, 10)).toBe(true);
    for (const [total, offset, length] of [
      [100, 91, 10],
      [100, -1, 10],
      [100, 0, 0],
      [0, 0, 0],
      [100, 0.5, 10],
      [FILE_MAX_BYTES + 1, 0, 10],
      [STRETCH_MAX_BYTES * 2, 0, STRETCH_MAX_BYTES + 1],
      ['100', 0, 10],
    ] as const) {
      expect(isStretchOf(total, offset, length)).toBe(false);
    }
  });
});
