import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { ENGINE_REGISTRY } from '@/lib/engines/registry';

import { ENGINE_GLYPHS } from './engine-glyphs';

const PUBLIC = join(__dirname, '..', '..', '..', 'public');

describe('the engines whose logo is in the repository', () => {
  it('name a vector file that is there, under public/brand/engines', () => {
    for (const [id, path] of Object.entries(ENGINE_GLYPHS)) {
      expect(id in ENGINE_REGISTRY, `${id} is an engine`).toBe(true);
      expect(path, `${id}'s logo is an SVG under /brand/engines/`).toMatch(/^\/brand\/engines\/[a-z0-9-]+\.svg$/);
      expect(existsSync(join(PUBLIC, path ?? '')), `${path} exists`).toBe(true);
    }
  });
});
