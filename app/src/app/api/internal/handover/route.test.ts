import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { INTERNAL_HANDOVER_PATH, internalToken } from '@/lib/live/internal';

/**
 * The handover's route at its boundary (ADR-199): it exists only for the Worker's proof, does the product's part of
 * the minute, and answers 503 when the journal cannot be read, so the cron's failure is logged.
 */

const KEY = new Uint8Array(32).fill(7);
const state = vi.hoisted(() => ({ freeze: vi.fn() }));

vi.mock('@/lib/ops/freeze', () => ({ freezeIntakes: () => state.freeze() }));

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
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.freeze.mockReset().mockResolvedValue({ frozen: 1, starting: 2 });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('does not exist without the Worker’s proof, and touches nothing', async () => {
    expect((await call({ op: 'plan' })).status).toBe(404);
    expect((await call({ op: 'plan' }, 'guess')).status).toBe(404);
    expect(state.freeze).not.toHaveBeenCalled();
  });

  it('freezes the minute’s intakes and answers how they stand', async () => {
    const response = await call({ op: 'plan' }, await internalToken(KEY));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ frozen: 1, starting: 2 });
  });

  it('answers 503 when the servers cannot be read, or the step throws', async () => {
    const token = await internalToken(KEY);
    state.freeze.mockResolvedValue({ ok: false, key: 'err.unexpected' });
    expect((await call({ op: 'plan' }, token)).status).toBe(503);
    state.freeze.mockRejectedValue(new Error('down'));
    expect((await call({ op: 'plan' }, token)).status).toBe(503);
  });

  it('refuses a body that is not its one operation', async () => {
    const token = await internalToken(KEY);
    for (const body of ['not json', {}, { op: 'freeze' }, { op: 'plan', extra: 1 }]) {
      expect((await call(body, token)).status).toBe(400);
    }
    expect(state.freeze).not.toHaveBeenCalled();
  });
});
