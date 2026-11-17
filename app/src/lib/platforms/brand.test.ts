import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { PLATFORM_IDS, PLATFORMS, nextPlatform, platformStyle } from './brand';

/** `app/`: the public files and the render script live under it. */
const APP = fileURLToPath(new URL('../../../', import.meta.url));
const PUBLIC = join(APP, 'public');

/** WCAG 2's relative luminance of a `#RRGGBB` colour. */
function luminance(hex: string): number {
  const channels = [1, 3, 5].map((at) => {
    const c = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light! + 0.05) / (dark! + 0.05);
}

/** A PNG's pixel size, from its header. */
function pngSize(path: string): { width: number; height: number } {
  const bytes = readFileSync(path);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

describe('the platforms a workflow page wears', () => {
  it('goes through all six in their order and back to the first', () => {
    const seen: string[] = [PLATFORM_IDS[0]];
    let id = nextPlatform(PLATFORM_IDS[0]);
    while (id !== PLATFORM_IDS[0]) {
      seen.push(id);
      id = nextPlatform(id);
    }
    expect(seen).toEqual([...PLATFORM_IDS]);
  });

  it.each(PLATFORM_IDS)('serves the official %s logo at the size it declares', (id) => {
    const brand = PLATFORMS[id];
    const path = join(PUBLIC, brand.logo);
    expect(existsSync(path)).toBe(true);
    expect(pngSize(path)).toEqual({ width: brand.width, height: brand.height });
  });

  it.each(PLATFORM_IDS)('sets words in %s’s ink at 4.5:1 or more on white and on the paper', (id) => {
    for (const ground of ['#FFFFFF', '#F7F8FC']) expect(contrast(PLATFORMS[id].ink, ground)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(PLATFORM_IDS)('lights the %s pictures with the colours the page wears (render.py)', (id) => {
    const script = readFileSync(join(APP, 'scripts/lts-art/render.py'), 'utf8');
    const entry = new RegExp(`'${id}': \\{[^}]*?'screen': \\(([^)]*)\\)`).exec(script);
    expect(entry).not.toBeNull();
    expect(entry?.[1]?.match(/#[0-9A-F]{6}/gi)).toEqual([...PLATFORMS[id].grade]);
  });

  it('dresses the page in the platform shown', () => {
    expect(platformStyle('snapchat')).toEqual({
      '--platform-1': '#FFFC00',
      '--platform-2': '#FFFC00',
      '--platform-3': '#FFFD59',
      '--platform-4': '#FFFD59',
      '--platform-ink': '#000000',
      '--platform-on': '#000000',
      '--platform-ground': '#FFFC00',
    });
  });
});
