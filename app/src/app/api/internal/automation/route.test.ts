import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { INTERNAL_AUTOMATION_PATH, internalToken } from '@/lib/live/internal';

/**
 * Full automation's route at its boundary (ADR-139): it exists only for the Worker's proof, plans the minute or moves
 * one due job a step, and answers 503 so the cron's failure is logged and the queue retries when the database cannot
 * be read.
 */

const KEY = new Uint8Array(32).fill(7);
const ORG = 'b0000000-0000-4000-8000-000000000001';
const JOB = 'b0000000-0000-4000-8000-000000000002';

const state = vi.hoisted(() => ({ plan: vi.fn(), advance: vi.fn(), told: [] as unknown[][] }));

vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.told.push(args) }));
vi.mock('@/lib/automation/watch', () => ({ planAutomation: (now: number) => state.plan(now) }));
vi.mock('@/lib/automation/conductor', () => ({ advanceJob: (org: string, id: string, now: number) => state.advance(org, id, now) }));

const { POST } = await import('./route');

async function call(body: unknown, proof?: string): Promise<Response> {
  return POST(
    new Request(`https://dashboard.uwumat9.com${INTERNAL_AUTOMATION_PATH}`, {
      method: 'POST',
      headers: proof ? { authorization: `Bearer ${proof}` } : {},
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
}

describe('POST /api/internal/automation', () => {
  beforeEach(() => {
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', Buffer.from(KEY).toString('base64'));
    state.told = [];
    state.plan.mockReset().mockResolvedValue({ looked: 1, rechecked: 0, queued: 2, due: [{ org: ORG, id: JOB }] });
    state.advance.mockReset().mockResolvedValue('make');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('does not exist without the Worker’s proof, and touches nothing', async () => {
    expect((await call({ op: 'plan' })).status).toBe(404);
    expect((await call({ op: 'advance', org: ORG, id: JOB }, 'guess')).status).toBe(404);
    expect(state.plan).not.toHaveBeenCalled();
    expect(state.advance).not.toHaveBeenCalled();
  });

  it('plans the minute and answers the due jobs', async () => {
    const response = await call({ op: 'plan' }, await internalToken(KEY));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ looked: 1, rechecked: 0, queued: 2, due: [{ org: ORG, id: JOB }] });
  });

  it('moves one job in its own organisation and answers the step it is at', async () => {
    const response = await call({ op: 'advance', org: ORG, id: JOB }, await internalToken(KEY));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ step: 'make' });
    expect(state.advance).toHaveBeenCalledWith(ORG, JOB, expect.any(Number));
  });

  it('answers a job another delivery holds as moved, so the queue lets it go', async () => {
    state.advance.mockResolvedValue(null);
    const response = await call({ op: 'advance', org: ORG, id: JOB }, await internalToken(KEY));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ step: null });
  });

  it('answers 503 when the database cannot be read, so the cron logs it and the queue retries', async () => {
    state.plan.mockResolvedValue({ ok: false, key: 'err.unexpected' });
    expect((await call({ op: 'plan' }, await internalToken(KEY))).status).toBe(503);
    state.advance.mockResolvedValue({ ok: false, key: 'err.unexpected' });
    expect((await call({ op: 'advance', org: ORG, id: JOB }, await internalToken(KEY))).status).toBe(503);
  });

  it('answers 503 when a step breaks past the conductor, and tells what broke by its lane', async () => {
    const broke = new Error('database unreachable');
    state.advance.mockRejectedValue(broke);
    expect((await call({ op: 'advance', org: ORG, id: JOB }, await internalToken(KEY))).status).toBe(503);
    expect(state.told).toEqual([['minute.failed', expect.any(String), 'error', { lane: 'automation', op: 'advance' }, { cause: broke }]]);
  });

  it('refuses a body that is not one of its two operations', async () => {
    const token = await internalToken(KEY);
    for (const body of ['not json', { op: 'advance', org: 'x', id: JOB }, { op: 'advance', org: ORG }, { op: 'plan', extra: 1 }]) {
      expect((await call(body, token)).status).toBe(400);
    }
    expect(state.advance).not.toHaveBeenCalled();
  });
});
