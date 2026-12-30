import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { INTERNAL_HANDOVER_PATH, internalToken } from '@/lib/live/internal';

/**
 * The handover's route at its boundary (ADR-199, ADR-200, ADR-206): it exists only for the Worker's proof, does each of
 * the product's parts of the minute, and answers 503 when any could not read the journal, so the cron's failure is logged.
 */

const KEY = new Uint8Array(32).fill(7);
const state = vi.hoisted(() => ({ freeze: vi.fn(), drain: vi.fn(), agents: vi.fn(), wishes: vi.fn(), told: [] as unknown[][] }));

vi.mock('@/lib/ops/freeze', () => ({ freezeIntakes: () => state.freeze() }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }));
vi.mock('@/lib/ops/drain', () => ({ drainServers: (nowMs: number) => state.drain(nowMs) }));
vi.mock('@/lib/ops/missing-agents', () => ({ tellMissingAgents: () => state.agents() }));
vi.mock('@/lib/ops/undone-wishes', () => ({ tellUndoneWishes: () => state.wishes() }));

const { POST } = await import('./route');

async function call(body: unknown, proof?: string): Promise<Response> {
  return POST(
    new Request(`https://dashboard.uwumat9.com${INTERNAL_HANDOVER_PATH}`, {
      method: 'POST',
      headers: proof ? { authorization: `Bearer ${proof}` } : {},
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
}

describe('POST /api/internal/handover', () => {
  beforeEach(() => {
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', Buffer.from(KEY).toString('base64'));
    state.told = [];
    state.freeze.mockReset().mockResolvedValue({ frozen: 1, starting: 2 });
    state.drain.mockReset().mockResolvedValue({ drained: 3, working: 4, failed: 0 });
    state.agents.mockReset().mockResolvedValue({ missing: 5, silent: 6, unended: 7 });
    state.wishes.mockReset().mockResolvedValue({ undone: 8 });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('does not exist without the Worker’s proof, and touches nothing', async () => {
    expect((await call({ op: 'plan' })).status).toBe(404);
    expect((await call({ op: 'plan' }, 'guess')).status).toBe(404);
    expect(state.freeze).not.toHaveBeenCalled();
    expect(state.drain).not.toHaveBeenCalled();
    expect(state.agents).not.toHaveBeenCalled();
    expect(state.wishes).not.toHaveBeenCalled();
  });

  it('freezes the minute’s intakes, drains the servers frozen before, looks for agents nobody hears from and wishes nobody fulfilled, and answers how each stands', async () => {
    const before = Date.now();
    const response = await call({ op: 'plan' }, await internalToken(KEY));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      freeze: { frozen: 1, starting: 2 },
      drain: { drained: 3, working: 4, failed: 0 },
      agents: { missing: 5, silent: 6, unended: 7 },
      wishes: { undone: 8 },
    });
    expect(state.drain.mock.calls[0]?.[0]).toBeGreaterThanOrEqual(before);
  });

  it.each([
    ['freeze', ['drain', 'agents', 'wishes']],
    ['drain', ['freeze', 'agents', 'wishes']],
    ['agents', ['freeze', 'drain', 'wishes']],
    ['wishes', ['freeze', 'drain', 'agents']],
  ] as const)('answers 503 when the %s part could not read the journal or threw, does the others all the same, and tells what broke', async (broken, others) => {
    const token = await internalToken(KEY);
    state[broken].mockResolvedValue({ ok: false, key: 'err.unexpected' });
    expect((await call({ op: 'plan' }, token)).status).toBe(503);
    expect(state.told).toEqual([]);
    const down = new Error('down');
    state[broken].mockRejectedValue(down);
    expect((await call({ op: 'plan' }, token)).status).toBe(503);
    expect(state.told).toEqual([['minute.failed', expect.any(String), 'error', { lane: 'handover', op: broken }, { cause: down }]]);
    for (const other of others) expect(state[other]).toHaveBeenCalledTimes(2);
  });

  it('refuses a body that is not its one operation', async () => {
    const token = await internalToken(KEY);
    for (const body of ['not json', {}, { op: 'freeze' }, { op: 'plan', extra: 1 }]) {
      expect((await call(body, token)).status).toBe(400);
    }
    expect(state.freeze).not.toHaveBeenCalled();
    expect(state.drain).not.toHaveBeenCalled();
  });
});
