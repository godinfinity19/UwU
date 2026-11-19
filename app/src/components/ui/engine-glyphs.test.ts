import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { ENGINE_REGISTRY } from '@/lib/engines/registry';

import { ENGINE_GLYPHS } from './engine-glyphs';

const PUBLIC = join(__dirname, '..', '..', '..', 'public');
/** a plain mark drawn inline costs less than a kilobyte (the owner's word of 2026-11-18) */
const MARK_BYTES = 1024;
/** an official icon that spells the name is allowed its letters */
const WORDS_BYTES = 3072;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47];

describe("the engines' own marks", () => {
  it('belong to engines the registry knows', () => {
    for (const id of Object.keys(ENGINE_GLYPHS)) expect(id in ENGINE_REGISTRY, `${id} is an engine`).toBe(true);
  });

  it('draw a vector inline under a kilobyte, in the brand colour, unless the icon spells the name', () => {
    for (const [id, glyph] of Object.entries(ENGINE_GLYPHS)) {
      if (glyph?.kind !== 'vector') continue;
      expect(glyph.color, `${id}'s colour is a hex`).toMatch(/^#[0-9A-F]{6}$/);
      expect(glyph.viewBox, `${id}'s box`).toMatch(/^0 0 \d+ \d+$/);
      expect(glyph.path, `${id}'s path is path data, nothing else`).toMatch(/^M[0-9MmLlHhVvCcSsQqTtAaZz.,\s-]+$/);
      expect(glyph.path.length, `${id}'s path size`).toBeLessThanOrEqual(glyph.words ? WORDS_BYTES : MARK_BYTES);
      expect(glyph.source, `${id} says where its mark comes from`).toMatch(/^https:\/\//);
    }
  });

  it('keep a raster mark as an official PNG under /brand/engines/, drawn at its own size', () => {
    for (const [id, glyph] of Object.entries(ENGINE_GLYPHS)) {
      if (glyph?.kind !== 'raster') continue;
      expect(glyph.src, `${id}'s file`).toMatch(/^\/brand\/engines\/[a-z0-9-]+\.png$/);
      const file = join(PUBLIC, glyph.src);
      expect(existsSync(file), `${glyph.src} exists`).toBe(true);
      expect([...readFileSync(file).subarray(0, 4)], `${glyph.src} is a PNG`).toEqual(PNG_SIGNATURE);
      expect(readFileSync(file).length, `${glyph.src} stays under a kilobyte`).toBeLessThanOrEqual(MARK_BYTES);
    }
  });
});
