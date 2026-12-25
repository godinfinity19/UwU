import type * as ReactModule from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RunFormat } from '@/lib/templates/content-repost/stories';

import { choicesFrom, mergeChoices, savedDestinations, storageKey, useChoices, videoChoices } from './customise-model';
import type { SetupDraft } from './setup-model';
import type { Account, AccountsState } from './setup-parts';

/* The hook's two React calls, run by hand, since this suite has no DOM: one slot of state, and an effect that is
   due when what it depends on changed. */
const host = vi.hoisted(() => ({ text: null as string | null, deps: null as readonly unknown[] | null, due: [] as (() => void)[] }));

vi.mock('react', async (original) => ({
  ...(await original<typeof ReactModule>()),
  useState: () => [
    host.text,
    (next: string | null) => {
      host.text = next;
    },
  ],
  useEffect: (effect: () => void, deps: readonly unknown[]) => {
    if (host.deps === null || deps.some((dep, i) => !Object.is(dep, host.deps?.[i]))) host.due.push(effect);
    host.deps = deps;
  },
}));

const A = 'a0000000-0000-4000-8000-000000000001';
const B = 'a0000000-0000-4000-8000-000000000002';
const C = 'a0000000-0000-4000-8000-000000000003';
const INSTALL = 'b0000000-0000-4000-8000-000000000001';

const account = (id: string, platform: Account['platform'] = 'facebook', status: Account['status'] = 'connected'): Account => ({
  id,
  platform,
  name: id,
  handle: null,
  parentId: null,
  status,
  connectedAt: '2026-12-01T00:00:00Z',
  picture: null,
  link: null,
  unlinked: false,
});
const read = (...accounts: Account[]): AccountsState => ({ state: 'read', accounts });
const READING: AccountsState = { state: 'reading' };
const UNREAD: AccountsState = { state: 'unread' };

const kept = new Map<string, string>();
const storage = {
  getItem: vi.fn((key: string): string | null => kept.get(key) ?? null),
  setItem: vi.fn((key: string, value: string): void => void kept.set(key, value)),
};

beforeEach(() => {
  kept.clear();
  host.due.length = 0;
  storage.getItem.mockClear();
  storage.setItem.mockClear();
  vi.stubGlobal('window', { localStorage: storage });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The hook from a fresh load of the page: each call renders it, runs the effect that is due, and renders again. */
function load(accounts: AccountsState = read(account(A))) {
  host.text = null;
  host.deps = null;
  const hook = useChoices;
  return (installId: string | null, format: RunFormat) => {
    hook(installId, format, accounts);
    host.due.splice(0).forEach((effect) => effect());
    return hook(installId, format, accounts);
  };
}

/** The draft after one change to what was stored, read back with the same accounts. */
const after = (stored: string | null, patch: Partial<SetupDraft>, format: RunFormat, accounts: AccountsState): SetupDraft =>
  choicesFrom(mergeChoices(stored, patch, format, accounts), format, accounts);

describe('the choices kept as text', () => {
  it('come back as they were made, and a start is told them', () => {
    const accounts = read(account(A));
    const clips = after(null, { quality: 'fast', count: 5, seconds: 180, destinations: [A] }, 'clips', accounts);
    expect(videoChoices(clips)).toEqual({ quality: 'fast', count: 5, seconds: 180, destinations: [A] });

    const stories = after(null, { style: 'passage', count: 4 }, 'stories', accounts);
    expect(videoChoices(stories)).toEqual({ format: 'stories', style: 'passage', quality: 'max', count: 4, destinations: [A] });
  });

  it('are three clips or eight stories until the person says otherwise', () => {
    expect(choicesFrom(null, 'clips', READING).count).toBe(3);
    expect(choicesFrom(null, 'stories', READING).count).toBe(8);
    expect(videoChoices(choicesFrom(null, 'clips', READING))).toEqual({ quality: 'max', count: 3, destinations: [] });
  });

  it('keep a saved account through a failed read of the accounts, and send it', () => {
    const saved = mergeChoices(null, { destinations: [A] }, 'clips', read(account(A)));

    const changed = mergeChoices(saved, { count: 4 }, 'clips', UNREAD);

    expect(savedDestinations(changed)).toEqual([A]);
    expect(videoChoices(choicesFrom(changed, 'clips', UNREAD))).toEqual({ quality: 'max', count: 4, destinations: [A] });
  });

  it('keep the pick of an account that needs a new sign-in while the others are changed', () => {
    const saved = JSON.stringify({ format: 'clips', destinations: [A, B] });
    const accounts = read(account(A), account(B, 'facebook', 'error'), account(C));
    expect(choicesFrom(saved, 'clips', accounts).destinations).toEqual([A]);

    const changed = mergeChoices(saved, { destinations: [A, C] }, 'clips', accounts);

    expect(savedDestinations(changed)).toEqual([A, C, B]);
  });

  it('keep the pick of an account a story cannot go to, and do not show it for stories', () => {
    const saved = JSON.stringify({ format: 'stories', destinations: [A, B] });
    const accounts = read(account(A), account(B, 'youtube'));
    expect(choicesFrom(saved, 'stories', accounts).destinations).toEqual([A]);

    expect(savedDestinations(mergeChoices(saved, { destinations: [] }, 'stories', accounts))).toEqual([B]);
  });

  it('pick nobody for a person who has not chosen until the accounts are read, then every connected one', () => {
    const text = mergeChoices(null, { quality: 'fast' }, 'clips', READING);

    expect(savedDestinations(text)).toBeNull();
    expect(choicesFrom(text, 'clips', READING).destinations).toEqual([]);
    expect(choicesFrom(text, 'clips', read(account(A), account(B, 'facebook', 'error'), account(C))).destinations).toEqual([A, C]);
  });

  it('remember that every account was unpicked', () => {
    const accounts = read(account(A), account(C));

    const none = mergeChoices(null, { destinations: [] }, 'clips', accounts);

    expect(savedDestinations(none)).toEqual([]);
    expect(choicesFrom(none, 'clips', accounts).destinations).toEqual([]);
  });

  it('give the defaults for text that is not a set of choices', () => {
    for (const text of ['{', '[]', '"clips"', 'null']) {
      expect(savedDestinations(text)).toBeNull();
      expect(choicesFrom(text, 'clips', read(account(A)))).toMatchObject({ quality: 'max', count: 3, destinations: [A] });
    }
  });
});

describe('the choices of an install, in the browser', () => {
  it('are read after the first painting and kept across a reload, for that install and format', () => {
    kept.set(storageKey(INSTALL, 'stories'), JSON.stringify({ format: 'stories', count: 2 }));
    host.text = null;
    host.deps = null;
    const hook = useChoices;
    expect(hook(INSTALL, 'stories', READING)[0].count).toBe(8);
    expect(storage.getItem).not.toHaveBeenCalled();

    const render = load();
    render(INSTALL, 'stories')[1]({ count: 6 });
    expect(render(INSTALL, 'stories')[0].count).toBe(6);

    const reloaded = load();
    expect(reloaded(INSTALL, 'stories')[0].count).toBe(6);
    expect(reloaded(INSTALL, 'clips')[0].count).toBe(3);
    expect(reloaded('another-install', 'stories')[0].count).toBe(8);
  });

  it('are the defaults where the storage cannot be read, and still change where it cannot be written', () => {
    storage.getItem.mockImplementationOnce(() => {
      throw new Error('refused');
    });
    storage.setItem.mockImplementationOnce(() => {
      throw new Error('full');
    });
    const render = load();

    const [draft, change] = render(INSTALL, 'clips');
    expect(draft).toMatchObject({ quality: 'max', count: 3, destinations: [A] });
    change({ count: 5 });

    expect(render(INSTALL, 'clips')[0].count).toBe(5);
  });

  it('touch no storage with no install, and live in memory', () => {
    const render = load();

    render(null, 'clips')[1]({ count: 5 });

    expect(render(null, 'clips')[0].count).toBe(5);
    expect(render(null, 'stories')[0].count).toBe(8);
    expect(storage.getItem).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalled();
  });
});
