import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

const { startKey } = await import('./start-key');

/** The shape the media service takes a key in (`addons/media/uwu_media/starts.py`, `START_KEY`), read from its source. */
function serviceShape(): RegExp {
  const source = readFileSync(fileURLToPath(new URL('../../../../../addons/media/uwu_media/starts.py', import.meta.url)), 'utf8');
  const [, pattern = ''] = /START_KEY = re\.compile\(r'([^']+)'\)/.exec(source) ?? [];
  expect(pattern).not.toBe('');
  return new RegExp(`^(?:${pattern})$`);
}

describe('startKey', () => {
  it('is the same key for the same start, in the shape the media service takes', () => {
    const key = startKey('link', 'org', 'connection', 'dQw4w9WgXcQ', { quality: 'max', count: 3 }, null);
    expect(startKey('link', 'org', 'connection', 'dQw4w9WgXcQ', { quality: 'max', count: 3 }, null)).toBe(key);
    expect(key).toMatch(serviceShape());
  });

  it('is another key once anything it is made of differs, wherever one part ends and the next begins', () => {
    const starts = [
      startKey('link', 'org', 'video', null),
      startKey('link', 'org', 'video', 'the-run-before'),
      startKey('link', 'other-org', 'video', null),
      startKey('link', 'orgvideo', null),
      startKey('link', 'org', 'video'),
      startKey('job', 'org', 'video', null),
    ];
    expect(new Set(starts).size).toBe(starts.length);
  });
});
