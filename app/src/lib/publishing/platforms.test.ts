import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { MESSAGES } from '@/lib/messages';
import type { PublishingPlatform } from '@/types/db';

import { CHANNELS } from './channels';
import { PLATFORM_ORDER, PLATFORM_REGISTRY, platformState, standingOf } from './platforms';

/** `app/src/lib/`: every `home` is a folder directly under it, as in the engine registry. */
const LIB = fileURLToPath(new URL('..', import.meta.url));

/** The platforms a clip can be published to: each has a channel (`channels/index.ts`, typed over `types/db.ts`). */
const KEPT: readonly PublishingPlatform[] = PLATFORM_ORDER.filter((id): id is PublishingPlatform => Object.hasOwn(CHANNELS, id));

function holdsModules(dir: string): boolean {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return false;
  return readdirSync(dir).some((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return holdsModules(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name);
  });
}

const ENTRIES = PLATFORM_ORDER.map((id) => PLATFORM_REGISTRY[id]);

describe('the social platforms the Publishing page shows, checked against the tree', () => {
  it('has something built and something not (so neither check below is vacuous)', () => {
    expect(ENTRIES.some((entry) => entry.state === 'built')).toBe(true);
    expect(ENTRIES.some((entry) => entry.state === 'soon')).toBe(true);
  });

  it('calls built exactly the platforms an account can be kept for', () => {
    expect(ENTRIES.filter((entry) => entry.state === 'built').map((entry) => entry.id)).toEqual([...KEPT]);
  });

  it.each(ENTRIES.filter((entry) => entry.state === 'built').map((entry) => [entry.id, entry.home]))('built "%s" has code in lib/%s', (_id, home) => {
    expect(holdsModules(join(LIB, home))).toBe(true);
  });

  it.each(ENTRIES.filter((entry) => entry.state === 'soon').map((entry) => [entry.id, entry.home]))(
    'soon "%s" has no lib/%s yet — if it does, flip the entry to built',
    (_id, home) => {
      expect(existsSync(join(LIB, home))).toBe(false);
    },
  );

  it('says how each platform stands from its accounts: connected, needing a new sign-in, or not connected', () => {
    const accounts = [
      { platform: 'facebook', status: 'connected', unlinked: false },
      { platform: 'facebook', status: 'error', unlinked: false },
      { platform: 'instagram', status: 'connected', unlinked: false },
    ] as const;
    expect(standingOf(accounts, 'facebook')).toEqual({ standing: 'attention', count: 2 });
    expect(standingOf(accounts, 'instagram')).toEqual({ standing: 'connected', count: 1 });
    expect(standingOf(accounts, 'tiktok')).toEqual({ standing: 'none', count: 0 });
    expect(standingOf([], 'facebook')).toEqual({ standing: 'none', count: 0 });
  });

  it('says unlinked, never “sign in again”, of an account its Page no longer has, and only while none there works', () => {
    const gone = { platform: 'instagram', status: 'error', unlinked: true } as const;
    const working = { platform: 'instagram', status: 'connected', unlinked: false } as const;
    const fallen = { platform: 'instagram', status: 'error', unlinked: false } as const;
    expect(standingOf([gone], 'instagram').standing).toBe('unlinked');
    expect(standingOf([gone, working], 'instagram').standing).toBe('connected');
    expect(standingOf([gone, working, fallen], 'instagram').standing).toBe('attention');
  });

  // The schedule's hint says which platforms keep a scheduled clip themselves. It said YouTube did for three weeks
  // after ADR-129 moved YouTube's scheduled uploads to the control plane, and a reviewer reads it while scheduling.
  it.each([
    ['en', ';'],
    ['ar', '،'],
  ] as const)('the %s schedule hint names as holding a clip itself exactly the platforms whose channel holds it', (locale, clauseEnd) => {
    const holders = MESSAGES[locale]['pub.when.hint'].split(clauseEnd)[0] ?? '';
    for (const id of KEPT) {
      // a name is a Latin word: in Arabic a conjunction joins it with no space («وYouTube»), so only Latin letters bound it
      const named = new RegExp(`(^|[^A-Za-z])${PLATFORM_REGISTRY[id].name}([^A-Za-z]|$)`).test(holders);
      expect([id, named]).toEqual([id, CHANNELS[id].holds === 'platform']);
    }
  });

  it('lists every platform once, under its own key, and answers each with its own state', () => {
    expect([...PLATFORM_ORDER].sort()).toEqual(Object.keys(PLATFORM_REGISTRY).sort());
    for (const id of PLATFORM_ORDER) {
      expect(PLATFORM_REGISTRY[id].id).toBe(id);
      expect(platformState(id)).toBe(PLATFORM_REGISTRY[id].state);
    }
  });
});
