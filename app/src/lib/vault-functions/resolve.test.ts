import { describe, expect, it, vi } from 'vitest';

import { call, CONSUMER, DONE, GRANT, world, type World } from '@/test/vault-world';
import { invokeFunction, RESERVATION_MS } from './invoke';
import type { ExecuteOutcome, ConsumerGrant } from './ledger';
import { resolveInvocation, type Truth } from './resolve';

/** An unknown outcome keeps its units until somebody says what happened, and is then charged once or freed. */

const ADDRESS = { org: 'org-a', consumer: 'node-1', requestId: 'request-1' };
const DID: Truth = { kind: 'done', output: { label: 'found' } };
const DID_NOT: Truth = { kind: 'not-done' };

const ask = (on: World, requestId = 'request-1') => invokeFunction(on.deps, CONSUMER, call(requestId));
const charged = (on: World) => on.store.invocations().filter((one) => one.state === 'settled').reduce((sum, one) => sum + one.units, 0);

async function unknown(): Promise<World> {
  const on = world();
  on.behave = async () => ({ kind: 'unknown' });
  await ask(on);
  return on;
}

describe('resolveInvocation', () => {
  it('charges a call found to have run, once, and answers it from then on', async () => {
    const on = await unknown();
    expect(await resolveInvocation(on.deps, ADDRESS, DID, 'operator')).toEqual({ ok: true });
    expect(await resolveInvocation(on.deps, ADDRESS, DID, 'operator')).toEqual({ ok: false, why: 'already-final' });
    expect(await resolveInvocation(on.deps, ADDRESS, DID_NOT, 'operator')).toEqual({ ok: false, why: 'already-final' });
    expect(await ask(on)).toEqual({ ok: true, output: { label: 'found' }, charged: 2, replayed: true });
    expect(charged(on)).toBe(2);
  });

  it('frees a call found not to have run', async () => {
    const on = await unknown();
    expect(await resolveInvocation(on.deps, ADDRESS, DID_NOT, 'operator')).toEqual({ ok: true });
    expect(await ask(on)).toEqual({ ok: false, why: 'failed' });
    expect(charged(on)).toBe(0);
  });

  it('keeps the reservation when the answer found is outside the schema', async () => {
    const on = await unknown();
    expect(await resolveInvocation(on.deps, ADDRESS, { kind: 'done', output: 1 }, 'operator')).toEqual({ ok: false, why: 'bad-output' });
    expect(await ask(on)).toEqual({ ok: false, why: 'unresolved' });
  });

  it('refuses a call that is not there, and one still within its reservation', async () => {
    const on = world();
    expect(await resolveInvocation(on.deps, ADDRESS, DID, 'operator')).toEqual({ ok: false, why: 'not-found' });
    let answer: (outcome: ExecuteOutcome) => void = () => {};
    const waiting = new Promise<ExecuteOutcome>((resolve) => (answer = resolve));
    on.behave = () => waiting;
    const first = ask(on);
    await vi.waitFor(() => expect(on.asked).toHaveLength(1));
    expect(await resolveInvocation(on.deps, ADDRESS, DID_NOT, 'operator')).toEqual({ ok: false, why: 'still-running' });
    on.clock += RESERVATION_MS;
    expect(await resolveInvocation(on.deps, ADDRESS, DID_NOT, 'operator')).toEqual({ ok: true });
    // the executor answers after all: what was resolved stands, and nothing is charged behind it
    answer(DONE);
    expect(await first).toEqual({ ok: false, why: 'failed' });
    expect(charged(on)).toBe(0);
  });
});

/** A small seeded generator (mulberry32): the project has no property-testing library, and a failure replays by seed. */
function seeded(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((((t ^ (t >>> 14)) >>> 0) / 4_294_967_296) * below) | 0;
  };
}

const OUTCOMES: readonly (() => Promise<ExecuteOutcome>)[] = [
  async () => DONE,
  async () => ({ kind: 'failed' }),
  async () => ({ kind: 'unknown' }),
  async () => ({ kind: 'done', output: null }),
  () => Promise.reject(new Error('gone')),
];

async function randomStep(on: World, pick: (below: number) => number): Promise<void> {
  const requestId = `request-${pick(8)}`;
  const move = pick(10);
  on.behave = OUTCOMES[pick(OUTCOMES.length)]!;
  if (move < 6) await invokeFunction(on.deps, CONSUMER, call(requestId, `line ${pick(2)}`));
  else if (move < 7) await Promise.all([ask(on, requestId), ask(on, requestId), ask(on, `request-${pick(8)}`)]);
  else if (move < 9) await resolveInvocation(on.deps, { ...ADDRESS, requestId }, pick(2) === 0 ? DID : DID_NOT, 'operator');
  else on.clock += pick(RESERVATION_MS);
}

describe('property: charged units never exceed the budget', () => {
  it('holds after every step of 200 seeded call sequences, and nothing runs twice', async () => {
    let settled = 0;
    for (let seed = 1; seed <= 200; seed += 1) {
      const pick = seeded(seed);
      const budgetUnits = pick(9);
      const grant: ConsumerGrant = { ...GRANT, budgetUnits, expiresAt: Number.MAX_SAFE_INTEGER };
      const on = world([grant]);
      const final = new Map<string, string>();
      for (let step = 0; step < 30; step += 1) {
        await randomStep(on, pick);
        const calls = on.store.invocations();
        const holding = calls.filter((one) => one.state !== 'released').reduce((sum, one) => sum + one.units, 0);
        expect(holding, `seed ${seed}`).toBeLessThanOrEqual(budgetUnits);
        for (const one of calls) {
          const before = final.get(one.requestId);
          if (before !== undefined) expect(one.state, `seed ${seed}`).toBe(before);
          if (one.state === 'settled' || one.state === 'released') final.set(one.requestId, one.state);
        }
      }
      expect(new Set(on.asked.map((one) => one.invocation)).size, `seed ${seed}`).toBe(on.asked.length);
      settled += charged(on);
    }
    // or else the sequences never reached a charge and the bound was held by nothing
    expect(settled).toBeGreaterThan(200);
  });
});
