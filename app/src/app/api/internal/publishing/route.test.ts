import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { INTERNAL_PUBLISHING_PATH, internalToken } from '@/lib/live/internal';

/**
 * The scheduler's route at its boundary (ADR-117, ADR-118): it exists only for the Worker's proof, plans the minute
 * or starts one due publication, and answers 503 so the cron's failure is logged and the queue retries when the
 * database cannot be read. No platform's app is asked for here: a YouTube video or a TikTok post moves on whether or
 * not Meta's app is set up on this Worker (each channel reads its own app, `lib/publishing/channels`).
 */

const KEY = new Uint8Array(32).fill(7);
const ID = 'b0000000-0000-4000-8000-000000000001';

const state = vi.hoisted(() => ({
  plan: vi.fn(),
  start: vi.fn(),
  cutOff: vi.fn(),
  identities: vi.fn(),
  forget: vi.fn(),
  sweep: vi.fn(),
  facts: vi.fn(),
  told: [] as unknown[][],
}));
const NO_FACTS = { reread: 0, gone: 0, aged: 0, runs: 0, drafts: 0 };

vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }));
vi.mock('@/lib/publishing/scheduler', () => ({ planPublishing: (options: unknown) => state.plan(options) }));
vi.mock('@/lib/publishing/cut-off', () => ({ endCutOffSends: (options: unknown) => state.cutOff(options) }));
vi.mock('@/lib/publishing/identity', () => ({ refreshIdentities: (options: unknown) => state.identities(options) }));
vi.mock('@/lib/publishing/freshness', () => ({ forgetFallenChannels: (options: unknown) => state.forget(options) }));
vi.mock('@/lib/publishing/cover-sweep', () => ({ sweepKeptCovers: (options: unknown) => state.sweep(options) }));
vi.mock('@/lib/automation/kept-facts', () => ({ keepFactsFresh: (options: unknown) => state.facts(options) }));
vi.mock('@/lib/publishing/publisher', () => ({
  startScheduled: (id: string, now: number) => state.start(id, now),
}));
// no database is in reach here: what reads one for real finds none
vi.mock('@/lib/supabase/admin', () => ({
  createSupabaseAdminClient: () => {
    throw new Error('no database here');
  },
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
    state.told = [];
    state.plan.mockReset().mockResolvedValue({ asked: 2, due: [ID] });
    state.cutOff.mockReset().mockResolvedValue(0);
    state.identities.mockReset().mockResolvedValue(1);
    state.forget.mockReset().mockResolvedValue(0);
    state.sweep.mockReset().mockResolvedValue(0);
    state.facts.mockReset().mockResolvedValue(NO_FACTS);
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

  it('plans the minute, then ends the sends cut off, reads the channels due a fresh read, forgets the fallen ones, sweeps the kept covers and keeps what YouTube told us fresh at the same instant, and answers all six', async () => {
    const facts = { reread: 50, gone: 1, aged: 2, runs: 3, drafts: 4 };
    state.cutOff.mockResolvedValue(3);
    state.forget.mockResolvedValue(1);
    state.sweep.mockResolvedValue(2);
    state.facts.mockResolvedValue(facts);
    const response = await call({ op: 'plan' }, await internalToken(KEY));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ asked: 2, due: [ID], cutOff: 3, identities: 1, forgotten: 1, swept: 2, facts });
    expect(state.plan).toHaveBeenCalledWith({ now: expect.any(Number) });
    const [{ now }] = state.plan.mock.calls[0] as [{ now: number }];
    expect(state.cutOff).toHaveBeenCalledWith({ now });
    expect(state.identities).toHaveBeenCalledWith({ now });
    expect(state.forget).toHaveBeenCalledWith({ now });
    expect(state.sweep).toHaveBeenCalledWith({ now });
    expect(state.facts).toHaveBeenCalledWith({ now });
    expect(state.plan.mock.invocationCallOrder[0]).toBeLessThan(state.cutOff.mock.invocationCallOrder[0] ?? 0);
    expect(state.cutOff.mock.invocationCallOrder[0]).toBeLessThan(state.identities.mock.invocationCallOrder[0] ?? 0);
    expect(state.sweep.mock.invocationCallOrder[0]).toBeLessThan(state.facts.mock.invocationCallOrder[0] ?? 0);
  });

  it('answers its due publications when keeping the facts fresh fails, database and all', async () => {
    const real = await vi.importActual<typeof import('@/lib/automation/kept-facts')>('@/lib/automation/kept-facts');
    state.facts.mockImplementation(real.keepFactsFresh);

    const response = await call({ op: 'plan' }, await internalToken(KEY));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ due: [ID], facts: NO_FACTS });
    // the four parts of the minute, each told by itself
    expect(state.told).toHaveLength(4);
    for (const [where, , level, tags] of state.told) expect([where, level, tags]).toEqual(['automation.source', 'error', { step: 'facts', why: 'thrown' }]);
  });

  it('reads no channel when the plan fails: the queue retries the minute first', async () => {
    state.plan.mockResolvedValue({ ok: false, key: 'err.readFailed' });

    expect((await call({ op: 'plan' }, await internalToken(KEY))).status).toBe(503);
    expect(state.cutOff).not.toHaveBeenCalled();
    expect(state.identities).not.toHaveBeenCalled();
    expect(state.forget).not.toHaveBeenCalled();
    expect(state.sweep).not.toHaveBeenCalled();
    expect(state.facts).not.toHaveBeenCalled();
  });

  it('plans the minute with no Meta app on the Worker: the other platforms do not wait for it', async () => {
    vi.stubEnv('META_APP_ID', '');
    vi.stubEnv('META_APP_SECRET', '');

    expect((await call({ op: 'plan' }, await internalToken(KEY))).status).toBe(200);
    expect(state.plan).toHaveBeenCalledOnce();
  });

  it('starts one due publication and answers how it stands', async () => {
    const response = await call({ op: 'start', id: ID }, await internalToken(KEY));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'processing' });
    expect(state.start).toHaveBeenCalledWith(ID, expect.any(Number));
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

  it('answers 503 when the plan fails outright, and tells what broke by its lane', async () => {
    const broke = new Error('database unreachable');
    state.plan.mockRejectedValue(broke);

    expect((await call({ op: 'plan' }, await internalToken(KEY))).status).toBe(503);
    expect(state.told).toEqual([['minute.failed', expect.any(String), 'error', { lane: 'publishing', op: 'plan' }, { cause: broke }]]);
  });
});
