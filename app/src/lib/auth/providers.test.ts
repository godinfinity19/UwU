import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { googleSignInState } from './providers';

/**
 * Whether Supabase Auth takes a Google sign-in, read from its public settings. What it promises: a provider
 * switched off reads as off (the page hides the button instead of sending people to Supabase's bare JSON error),
 * a settings page it cannot read is "unknown" rather than a guess, and one answer serves a minute.
 */

const URL = 'https://project.supabase.co';
const KEY = 'anon-key-for-tests';

function answering(body: unknown, status = 200) {
  return vi.fn(async (_input: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status }));
}

/** Each test reads at its own minute, so the one-minute memory never carries an answer between tests. */
let minute = 0;
const at = (): number => ++minute * 10 * 60_000;

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', URL);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', KEY);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('googleSignInState', () => {
  it('reads on when Supabase Auth takes Google', async () => {
    const fetcher = answering({ external: { google: true, email: true } });
    expect(await googleSignInState(at(), fetcher)).toBe('on');
    expect(fetcher).toHaveBeenCalledWith(`${URL}/auth/v1/settings`, expect.objectContaining({ headers: { apikey: KEY } }));
  });

  it('reads off when the provider is switched off, and says so to the server log', async () => {
    expect(await googleSignInState(at(), answering({ external: { google: false, email: true } }))).toBe('off');
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('Google sign-in is switched off'));
  });

  it('reads off when the settings do not name Google at all', async () => {
    expect(await googleSignInState(at(), answering({ external: { email: true } }))).toBe('off');
  });

  it('reads unknown, never off, when the settings cannot be read', async () => {
    expect(await googleSignInState(at(), answering({ message: 'nope' }, 503))).toBe('unknown');
    expect(await googleSignInState(at(), answering({ unexpected: true }))).toBe('unknown');
    const failing = vi.fn(async () => {
      throw new TypeError('network down');
    });
    expect(await googleSignInState(at(), failing)).toBe('unknown');
  });

  it('keeps one answer for a minute', async () => {
    const now = at();
    const fetcher = answering({ external: { google: true } });
    await googleSignInState(now, fetcher);
    expect(await googleSignInState(now + 59_000, fetcher)).toBe('on');
    expect(fetcher).toHaveBeenCalledTimes(1);
    await googleSignInState(now + 61_000, fetcher);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('reads off without asking when Supabase is not configured', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    const fetcher = answering({ external: { google: true } });
    expect(await googleSignInState(at(), fetcher)).toBe('off');
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('googleSignInState in a design preview', () => {
  it('asks nobody and reads unknown, so the page is looked at with its button (BUG-124)', async () => {
    vi.stubEnv('UWU_DESIGN_PREVIEW', '1');
    const fetcher = answering({ external: { google: true } });
    expect(await googleSignInState(at(), fetcher)).toBe('unknown');
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe('googleSignInState on our own database', () => {
  const OWN = { url: 'https://data.example.com', anonKey: 'own-anon', serviceKey: 'own-service', doorKey: 'own-door' };
  beforeEach(() => {
    vi.stubEnv('DATABASE_PHASE', 'own');
    vi.stubEnv('OWN_DATABASE', JSON.stringify(OWN));
  });

  it('asks ours, with the door key, following no redirect', async () => {
    const fetcher = answering({ external: { google: true } });
    expect(await googleSignInState(at(), fetcher)).toBe('on');
    expect(fetcher).toHaveBeenCalledWith(`${OWN.url}/auth/v1/settings`, expect.objectContaining({ redirect: 'manual' }));
    expect(new Headers(fetcher.mock.lastCall?.[1]?.headers).get('x-uwu-door')).toBe(OWN.doorKey);
  });

  it('does not remember one database’s answer for another', async () => {
    const now = at();
    expect(await googleSignInState(now, answering({ external: { google: true } }))).toBe('on');
    vi.stubEnv('DATABASE_PHASE', 'supabase');
    expect(await googleSignInState(now + 1_000, answering({ external: { google: false } }))).toBe('off');
  });
});
