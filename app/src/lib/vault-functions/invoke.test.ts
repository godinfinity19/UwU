import { describe, expect, it, vi } from 'vitest';

import { ANALYZE, call, CONSUMER, DONE, GRANT, world, type World } from '@/test/vault-world';
import { invokeFunction, RESERVATION_MS, type Caller } from './invoke';
import type { ExecuteOutcome } from './ledger';

/**
 * One function call (`MASTER-PLAN.md` §8, R11, R12): the consumer's own right is checked, budget is reserved, the
 * function runs through a port and the call is settled once.
 */

const ask = (on: World, body: unknown, caller: Caller = CONSUMER) => invokeFunction(on.deps, caller, body);
const spent = (on: World) => on.store.invocations().filter((one) => one.state !== 'released').reduce((sum, one) => sum + one.units, 0);

/** An executor that answers only when the test says so. */
function held(on: World): (outcome: ExecuteOutcome) => void {
  let answer: (outcome: ExecuteOutcome) => void = () => {};
  const waiting = new Promise<ExecuteOutcome>((resolve) => (answer = resolve));
  on.behave = () => waiting;
  return (outcome) => answer(outcome);
}

describe('invokeFunction', () => {
  it('runs a standalone paid call for a consumer and charges it once', async () => {
    const on = world();
    expect(await ask(on, call('request-1'))).toEqual({ ok: true, output: { label: 'calm' }, charged: 2, replayed: false });
    expect(spent(on)).toBe(2);
    expect(on.asked).toHaveLength(1);
  });

  it('refuses a management identity, so a server’s own key buys nothing here', async () => {
    const on = world();
    const answer = await ask(on, call('request-1'), { kind: 'management', server: 'server-1' });
    expect(answer).toEqual({ ok: false, why: 'not-a-consumer' });
    expect(on.asked).toEqual([]);
  });

  it('answers the same request id and body from the record, without running or charging again', async () => {
    const on = world();
    await ask(on, call('request-1'));
    expect(await ask(on, call('request-1'))).toEqual({ ok: true, output: { label: 'calm' }, charged: 2, replayed: true });
    expect(on.asked).toHaveLength(1);
    expect(spent(on)).toBe(2);
  });

  it('refuses the same request id with another body as a conflict', async () => {
    const on = world();
    await ask(on, call('request-1'));
    expect(await ask(on, call('request-1', 'another line'))).toEqual({ ok: false, why: 'conflict' });
    expect(on.asked).toHaveLength(1);
  });

  it('runs two requests that arrive together under one id only once', async () => {
    const on = world();
    const answers = await Promise.all([ask(on, call('request-1')), ask(on, call('request-1'))]);
    expect(answers).toContainEqual({ ok: false, why: 'in-progress' });
    expect(on.asked).toHaveLength(1);
  });

  it('refuses before executing once the quota is spent, and still answers what it already did', async () => {
    const on = world();
    const ids = ['request-1', 'request-2', 'request-3', 'request-4'];
    const answers = await Promise.all(ids.map((id) => ask(on, call(id))));
    expect(answers.filter((answer) => answer.ok)).toHaveLength(3);
    expect(answers).toContainEqual({ ok: false, why: 'quota' });
    expect(on.asked).toHaveLength(3);
    const done = ids[answers.findIndex((answer) => answer.ok)]!;
    expect(await ask(on, call(done))).toMatchObject({ ok: true, replayed: true });
  });

  it.each([
    ['revoked', { revoked: true }, 'revoked'],
    ['expiry: a grant ended by the store’s clock', { expiresAt: 1_000_000 }, 'expired'],
    ['of another organisation', { org: 'org-b' }, 'no-right'],
    ['of another consumer', { consumer: 'node-2' }, 'no-right'],
    ['for another version', { version: 2 }, 'no-right'],
    ['with a budget that is no number', { budgetUnits: Number.NaN }, 'quota'],
  ])('refuses a right that is %s', async (_name, change, why) => {
    const on = world([{ ...GRANT, ...change }]);
    expect(await ask(on, call('request-1'))).toEqual({ ok: false, why });
    expect(on.asked).toEqual([]);
  });

  it('refuses a consumer revoked after its call, even for the stored answer', async () => {
    const on = world();
    await ask(on, call('request-1'));
    on.store.revoke(GRANT.id);
    expect(await ask(on, call('request-1'))).toEqual({ ok: false, why: 'revoked' });
  });

  it.each([
    ['a body that is not a call', { requestId: 'request-1' }, 'malformed'],
    ['an unknown field', { ...(call('request-1') as object), model: 'x' }, 'malformed'],
    ['a management command', { ...(call('request-1') as object), fn: 'server.restart' }, 'unknown-function'],
    ['a version that is not there', { ...(call('request-1') as object), version: 2 }, 'unknown-function'],
    ['input outside the schema', { ...(call('request-1') as object), input: { url: 'x' } }, 'bad-input'],
  ])('refuses %s without reserving', async (_name, body, why) => {
    const on = world();
    expect(await ask(on, body)).toEqual({ ok: false, why });
    expect(on.store.invocations()).toEqual([]);
  });

  it.each([0, -2, 0.5, Number.NaN])('reserves nothing for a function priced at %s units', async (units) => {
    const on = world([GRANT], [{ ...ANALYZE, units }]);
    expect(await ask(on, call('request-1'))).toEqual({ ok: false, why: 'quota' });
    expect(on.asked).toEqual([]);
  });

  it('refuses a disabled function', async () => {
    const on = world([GRANT], [{ ...ANALYZE, disabled: true }]);
    expect(await ask(on, call('request-1'))).toEqual({ ok: false, why: 'disabled' });
  });

  it.each([
    ['says it did not run', async (): Promise<ExecuteOutcome> => ({ kind: 'failed' }), 'failed'],
    ['answers outside the output schema', async (): Promise<ExecuteOutcome> => ({ kind: 'done', output: { x: 1 } }), 'bad-output'],
  ])('frees the reservation when the executor %s, and keeps that answer', async (_name, behave, why) => {
    const on = world();
    on.behave = behave;
    expect(await ask(on, call('request-1'))).toEqual({ ok: false, why });
    expect(await ask(on, call('request-1'))).toEqual({ ok: false, why });
    expect(spent(on)).toBe(0);
    expect(on.asked).toHaveLength(1);
  });

  it.each([
    ['cannot tell', async (): Promise<ExecuteOutcome> => ({ kind: 'unknown' })],
    ['throws, as when a remote function is unavailable', async (): Promise<ExecuteOutcome> => Promise.reject(new Error('gone'))],
  ])('keeps the reservation when the executor %s', async (_name, behave) => {
    const on = world();
    on.behave = behave;
    expect(await ask(on, call('request-1'))).toEqual({ ok: false, why: 'unresolved' });
    on.behave = async () => DONE;
    on.clock += RESERVATION_MS * 10;
    expect(await ask(on, call('request-1'))).toEqual({ ok: false, why: 'unresolved' });
    expect(spent(on)).toBe(2);
    expect(on.asked).toHaveLength(1);
  });

  it('turns unresolved at the reservation’s end by the store’s clock, and settles a late answer once', async () => {
    const on = world();
    const answer = held(on);
    const first = ask(on, call('request-1'));
    await vi.waitFor(() => expect(on.asked).toHaveLength(1));
    on.clock += RESERVATION_MS - 1;
    expect(await ask(on, call('request-1'))).toEqual({ ok: false, why: 'in-progress' });
    on.clock += 1;
    expect(await ask(on, call('request-1'))).toEqual({ ok: false, why: 'unresolved' });
    expect(spent(on)).toBe(2);
    answer(DONE);
    expect(await first).toMatchObject({ ok: true, charged: 2 });
    expect(spent(on)).toBe(2);
    expect(on.asked).toHaveLength(1);
  });

  it('names one stable invocation to the executor, different for each consumer', async () => {
    const other = { ...GRANT, id: 'grant-2', consumer: 'node-2' };
    const on = world([GRANT, other]);
    await ask(on, call('request-1'));
    await ask(on, call('request-1'), { kind: 'consumer', org: 'org-a', consumer: 'node-2' });
    expect(on.asked[0]?.invocation).toMatch(/^[0-9a-f]{64}$/);
    expect(on.asked[0]?.invocation).not.toBe(on.asked[1]?.invocation);
  });
});
