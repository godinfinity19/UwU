import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  /** what the error tracker was told, each as where, line, level and tags */
  told: [] as unknown[][],
  cookiesSet: [] as string[],
}));

vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => undefined, set: (name: string) => state.cookiesSet.push(name), delete: vi.fn() }) }));
vi.mock('@/lib/org/session', () => ({ session: async () => ({ orgId: '11111111-1111-4111-8111-111111111111', userId: 'u-1' }) }));
vi.mock('@/lib/env', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/env')>()),
  metaSettings: () => ({ ok: false, missing: ['META_APP_SECRET'] }),
  tiktokSettings: () => ({ ok: false, missing: ['TIKTOK_CLIENT_SECRET'] }),
}));

const { startMetaConnect, startPlatformConnect } = await import('./actions');

/** Connecting an account to a platform whose app is not set up here: nothing opens, and whoever runs the installation is told. */
describe('connecting a platform that is not set up here', () => {
  beforeEach(() => {
    state.told = [];
    state.cookiesSet = [];
  });

  it('opens no dialog of Meta’s, and tells which setting is missing', async () => {
    expect(await startMetaConnect()).toMatchObject({ ok: false, key: 'pub.meta.unavailable' });
    expect(state.told).toEqual([['publishing.setup', expect.stringContaining('META_APP_SECRET'), 'error', { platform: 'meta' }]]);
    expect(state.cookiesSet).toEqual([]);
  });

  it('opens no dialog of another platform’s, and tells which setting is missing', async () => {
    expect(await startPlatformConnect('tiktok')).toMatchObject({ ok: false, key: 'pub.err.notSetUp' });
    expect(state.told).toEqual([['publishing.setup', expect.stringContaining('TIKTOK_CLIENT_SECRET'), 'error', { platform: 'tiktok' }]]);
    expect(state.cookiesSet).toEqual([]);
  });
});
