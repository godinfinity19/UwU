import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { INTERNAL_PUBLISHING_PATH, internalToken } from '@/lib/live/internal';
import { META_REQUIRED_NAMES } from '@/lib/meta/names';

/**
 * The scheduler's route at its boundary (ADR-117): it exists only for the Worker's proof, plans the minute or
 * starts one due publication, and answers 503 so the cron's failure is logged and the queue retries when the
 * database cannot be read or the Meta app is not set up.
 */

const KEY = new Uint8Array(32).fill(7);
const ID = 'b0000000-0000-4000-8000-000000000001';

const state = vi.hoisted(() => {
  const appKey = 'app-key-for-tests';
  const ready = {
    ok: true as const,
    appId: '123456789',
    appSecret: appKey,
    loginConfigId: null,
  };
  return {
    appKey,
    ready,
    plan: vi.fn(),
    start: vi.fn(),
    meta: ready as typeof ready | { ok: false; missing: readonly string[] },
  };
});

vi.mock('@/lib/publishing/scheduler', () => ({ planPublishing: (options: unknown) => state.plan(options) }));
vi.mock('@/lib/publishing/publisher', () => ({
  startScheduled: (id: string, key: string, now: number) => state.start(id, key, now),
}));
vi.mock('@/lib/env', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/env')>()),
  metaSettings: () => state.meta,
}));

const { POST } = await import('./route');

async function call(body: unknown, proof?: string): Promise<Response> {
  return POST(
    new Request(`https://dashboard.uwumat9.com${INTERNAL_PUBLISHING_PATH}`, {
      method: 'POST',
      headers: proof ? { authorization: `Bearer ${proof}` } : {},
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
}

describe('POST /api/internal/publishing', () => {
  beforeEach(() => {
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', Buffer.from(KEY).toString('base64'));
    state.meta = state.ready;
    state.plan.mockReset().mockResolvedValue({ asked: 2, due: [ID] });
    state.start.mockReset().mockResolvedValue({ accountId: 'a0000000-0000-4000-8000-000000000002', status: 'processing', key: null });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('does not exist without the Worker’s proof, and touches nothing', async () => {
    expect((await call({ op: 'plan' })).status).toBe(404);
    expect((await call({ op: 'start', id: ID }, 'guess')).status).toBe(404);
    expect(state.plan).not.toHaveBeenCalled();
    expect(state.start).not.toHaveBeenCalled();
  });

  it('plans the minute with the Meta app’s key, and answers the due publications', async () => {
    const response = await call({ op: 'plan' }, await internalToken(KEY));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ asked: 2, due: [ID] });
    expect(state.plan).toHaveBeenCalledWith({ appSecret: state.appKey, now: expect.any(Number) });
  });

  it('starts one due publication and answers how it stands', async () => {
    const response = await call({ op: 'start', id: ID }, await internalToken(KEY));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'processing' });
    expect(state.start).toHaveBeenCalledWith(ID, state.appKey, expect.any(Number));
  });

  it('answers a publication another delivery already took as done, so the queue does not retry it', async () => {
    state.start.mockResolvedValue(null);

    const response = await call({ op: 'start', id: ID }, await internalToken(KEY));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: null });
  });

  it('refuses a malformed body, or one carrying anything it did not ask for', async () => {
    const proof = await internalToken(KEY);

    for (const body of ['{', { op: 'drop' }, { op: 'start' }, { op: 'start', id: 'x' }, { op: 'plan', due: [ID] }]) {
      expect((await call(body, proof)).status, JSON.stringify(body)).toBe(400);
    }
    expect(state.plan).not.toHaveBeenCalled();
    expect(state.start).not.toHaveBeenCalled();
  });

  it('answers 503 when the database cannot be read, so the queue retries', async () => {
    state.start.mockResolvedValue({ ok: false, key: 'err.saveFailed' });

    expect((await call({ op: 'start', id: ID }, await internalToken(KEY))).status).toBe(503);
  });

  it('answers 503 and logs which settings are missing when the Meta app is not set up, and moves nothing', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.meta = { ok: false, missing: [...META_REQUIRED_NAMES] };

    expect((await call({ op: 'plan' }, await internalToken(KEY))).status).toBe(503);
    expect(state.plan).not.toHaveBeenCalled();
    expect(logged.mock.calls.flat().join(' ')).toContain(META_REQUIRED_NAMES[1]);
  });

  it('answers 503 and logs when the plan fails outright', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.plan.mockRejectedValue(new Error('database unreachable'));

    expect((await call({ op: 'plan' }, await internalToken(KEY))).status).toBe(503);
    expect(logged).toHaveBeenCalled();
  });
});
