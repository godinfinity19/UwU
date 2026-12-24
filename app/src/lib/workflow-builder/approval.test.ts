import { describe, expect, it } from 'vitest';

import { approvePlan, MOST_LIFETIME_MS, requestDeploy, verifyApproval, type Approval, type Candidate } from './approval';
import { checkPlan } from './check';
import { EXAMPLE_CONTEXT, EXAMPLE_PLAN } from '@/test/builder-example';
import { runOrder } from './graph';
import type { Plan, PlanStep } from './plan';

/**
 * An approval is for exactly what was shown: organisation, plan revision, the plan's own digest, target and cost
 * ceiling, until it expires. And it never deploys: the licence for a real target is an open question (`PRD-11`).
 */

const NOW = 1_800_000_000_000;
const OTHER_ORG = '00000000-0000-4000-8000-000000000002';

const context = {
  ...EXAMPLE_CONTEXT,
  connections: [...EXAMPLE_CONTEXT.connections, { id: 'conn-sheet-2', org: EXAMPLE_CONTEXT.org, family: 'sheets' as const }],
  destinations: [...EXAMPLE_CONTEXT.destinations, { id: 'dest-two', org: EXAMPLE_CONTEXT.org, kind: 'email' as const }],
};
const shown: Candidate = { plan: EXAMPLE_PLAN, context, target: { kind: 'simulator' } };

async function approved(candidate: Candidate = shown): Promise<Approval> {
  const result = await approvePlan(candidate, NOW, 60_000);
  if (!result.ok) throw new Error(result.why);
  return result.approval;
}

function withStep(plan: Plan, id: string, change: Partial<PlanStep>): Plan {
  return { ...plan, steps: plan.steps.map((step) => (step.id === id ? { ...step, ...change } : step)) };
}

async function voided(candidate: Candidate, now = NOW): Promise<readonly string[]> {
  const verdict = await verifyApproval(await approved(), candidate, now);
  return verdict.ok ? [] : verdict.voided;
}

describe('approvePlan and verifyApproval', () => {
  it('stands for the same candidate, however its steps and links are ordered', async () => {
    const plan = { ...EXAMPLE_PLAN, steps: [...EXAMPLE_PLAN.steps].reverse(), links: [...EXAMPLE_PLAN.links].reverse() };
    expect(await voided({ ...shown, plan })).toEqual([]);
  });

  it('does not approve a plan that fails its checks, nor for a lifetime that is none or too long', async () => {
    const broken = { ...shown, plan: withStep(EXAMPLE_PLAN, 'read', { connection: 'conn-nowhere' }) };
    expect(await approvePlan(broken, NOW, 60_000)).toEqual({ ok: false, why: 'findings' });
    for (const lifetime of [0, -1, Number.NaN, Infinity, MOST_LIFETIME_MS + 1]) {
      expect(await approvePlan(shown, NOW, lifetime)).toEqual({ ok: false, why: 'bad-lifetime' });
    }
    expect(await approvePlan(shown, Number.NaN, 60_000)).toEqual({ ok: false, why: 'bad-lifetime' });
  });

  it('expires at its moment', async () => {
    expect(await voided(shown, NOW + 59_999)).toEqual([]);
    expect(await voided(shown, NOW + 60_000)).toEqual(['expired']);
    expect(await voided(shown, Number.NaN)).toEqual(['expired']);
  });

  it.each([
    ['target', { ...shown, target: { kind: 'engine' as const, ref: 'engine-1' } }, ['target']],
    ['cost ceiling', { ...shown, context: { ...context, ceilingUnits: 11 } }, ['cost-ceiling']],
    ['organisation', { ...shown, context: { ...context, org: OTHER_ORG } }, ['organisation', 'checks']],
    ['revision', { ...shown, plan: { ...EXAMPLE_PLAN, revision: 2 } }, ['revision', 'plan']],
    ['settings', { ...shown, plan: withStep(EXAMPLE_PLAN, 'send', { settings: { subject: 'Other' } }) }, ['plan', 'settings']],
    ['permissions', { ...shown, plan: withStep(EXAMPLE_PLAN, 'read', { connection: 'conn-sheet-2' }) }, ['plan', 'permissions']],
    ['payload policy', { ...shown, plan: withStep(EXAMPLE_PLAN, 'send', { destination: 'dest-two' }) }, ['plan', 'payload']],
    ['a right taken away', { ...shown, context: { ...context, allowed: [] } }, ['checks']],
  ])('is voided by another %s, and says so', async (_name, candidate, expected) => {
    expect(await voided(candidate)).toEqual(expected);
  });
});

describe('requestDeploy', () => {
  const engine: Candidate = { ...shown, target: { kind: 'engine', ref: 'engine-1' } };

  it('keeps a real target blocked even with a valid approval for it', async () => {
    const approval = await approved(engine);
    expect(await verifyApproval(approval, engine, NOW)).toEqual({ ok: true });
    expect(await requestDeploy(approval, engine, NOW)).toEqual({ ok: false, why: 'target-not-licensed' });
  });

  it('refuses a void approval as void, and a valid one for the simulator since there is nothing to deploy', async () => {
    const approval = await approved();
    expect(await requestDeploy(approval, shown, NOW + 60_000)).toEqual({ ok: false, why: 'approval-void', voided: ['expired'] });
    expect(await requestDeploy(approval, shown, NOW)).toEqual({ ok: false, why: 'simulator-only' });
  });
});

/** A small seeded generator (mulberry32): the project has no property-testing library, and a failure replays by seed. */
function seeded(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return (((t ^ (t >>> 14)) >>> 0) / 4_294_967_296 * below) | 0;
  };
}

type Mutation = (candidate: Candidate, pick: (below: number) => number) => Candidate;

const onPlan = (candidate: Candidate, change: (plan: Plan) => Plan): Candidate => ({ ...candidate, plan: change(candidate.plan) });
const setting = (id: string, settings: PlanStep['settings']): Mutation => (candidate) =>
  onPlan(candidate, (plan) => withStep(plan, id, { settings }));

const MUTATIONS: readonly Mutation[] = [
  (c, pick) => setting('read', { maxRows: 51 + pick(50) })(c, pick),
  (c, pick) => setting('send', { subject: `Report ${pick(1_000_000)}` })(c, pick),
  (c, pick) => setting('every-day', { timezone: 'UTC', at: `0${pick(10)}:30` })(c, pick),
  setting('render', { format: 'pdf' }),
  setting('approve', { approver: 'admin' }),
  setting('summarise', { fields: ['returns', 'orders'] }),
  (c, pick) => onPlan(c, (plan) => ({ ...plan, name: `Report ${pick(1_000_000)}` })),
  (c, pick) => onPlan(c, (plan) => ({ ...plan, id: `plan-${pick(1_000_000)}` })),
  (c, pick) => onPlan(c, (plan) => ({ ...plan, revision: plan.revision + 1 + pick(5) })),
  (c) => onPlan(c, (plan) => withStep(plan, 'read', { connection: 'conn-sheet-2' })),
  (c) => onPlan(c, (plan) => withStep(plan, 'send', { destination: 'dest-two' })),
  (c, pick) =>
    onPlan(c, (plan) => ({
      ...plan,
      steps: [...plan.steps, { ...plan.steps[0]!, id: `extra-${pick(1_000_000)}` }],
    })),
  (c, pick) =>
    onPlan(c, (plan) => {
      const dropped = pick(plan.links.length);
      return { ...plan, links: plan.links.filter((_, at) => at !== dropped) };
    }),
  // the approval step taken out, its neighbours joined
  (c) =>
    onPlan(c, (plan) => ({
      ...plan,
      steps: plan.steps.filter((step) => step.id !== 'approve'),
      links: plan.links.flatMap((link) => (link.from === 'approve' ? [] : [link.to === 'approve' ? { ...link, to: 'send' } : link])),
    })),
  (c, pick) => ({ ...c, context: { ...c.context, ceilingUnits: 11 + pick(100) } }),
  (c, pick) => ({ ...c, target: { kind: 'engine', ref: `engine-${pick(100)}` } }),
];

describe('property: any change to an approved candidate voids the approval', () => {
  it('holds over 300 seeded mixes of changes', async () => {
    const approval = await approved();
    let stillValidPlans = 0;
    for (let seed = 1; seed <= 300; seed += 1) {
      const pick = seeded(seed);
      let candidate = shown;
      for (let left = 1 + pick(3); left > 0; left -= 1) candidate = MUTATIONS[pick(MUTATIONS.length)]!(candidate, pick);
      const verdict = await verifyApproval(approval, candidate, NOW);
      expect(verdict.ok, `seed ${seed}`).toBe(false);
      if (checkPlan(candidate.plan, candidate.context).ok) stillValidPlans += 1;
    }
    // or else the checks alone would be voiding, and the digests would go untried
    expect(stillValidPlans).toBeGreaterThan(150);
  });
});

describe('property: a cyclic graph is always refused', () => {
  it('holds over 300 seeded back links', async () => {
    const order = ['every-day', 'read', 'summarise', 'render', 'approve', 'send'];
    for (let seed = 1; seed <= 300; seed += 1) {
      const pick = seeded(seed);
      const to = pick(order.length);
      const from = to + pick(order.length - to);
      const links = [...EXAMPLE_PLAN.links, { from: order[from]!, to: order[to]!, input: 'document' }];
      const checked = checkPlan({ ...EXAMPLE_PLAN, links }, context);
      expect(!checked.ok && checked.findings.some((finding) => finding.code === 'cycle'), `seed ${seed}`).toBe(true);
    }
  });

  it('holds over 300 seeded graphs that hide one loop among random links', () => {
    for (let seed = 1; seed <= 300; seed += 1) {
      const pick = seeded(seed);
      const nodes = Array.from({ length: 2 + pick(18) }, (_, at) => `n${at}`);
      const loop = nodes.slice(0, 1 + pick(nodes.length));
      const links = loop.map((from, at) => ({ from, to: loop[(at + 1) % loop.length]! }));
      for (let extra = pick(10); extra > 0; extra -= 1) links.push({ from: nodes[pick(nodes.length)]!, to: nodes[pick(nodes.length)]! });
      expect(runOrder(nodes, links), `seed ${seed}`).toBeNull();
    }
  });
});
