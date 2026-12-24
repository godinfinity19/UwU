import { describe, expect, it } from 'vitest';

import { checkPlan, type BuilderContext, type FindingCode } from './check';
import { EXAMPLE_CONTEXT, EXAMPLE_PLAN } from '@/test/builder-example';
import { MOST_PLAN_LENGTH, readPlan, type Plan, type PlanStep } from './plan';

/** A plan is what a model wrote: it is read as untrusted text, and every refusal is a finding, never an exception. */

function codes(plan: Plan, context: BuilderContext = EXAMPLE_CONTEXT): FindingCode[] {
  const checked = checkPlan(plan, context);
  return checked.ok ? [] : checked.findings.map((finding) => finding.code);
}

function withStep(id: string, change: Partial<PlanStep>): Plan {
  return { ...EXAMPLE_PLAN, steps: EXAMPLE_PLAN.steps.map((step) => (step.id === id ? { ...step, ...change } : step)) };
}

describe('readPlan', () => {
  it('reads the example plan back from its text', () => {
    expect(readPlan(JSON.stringify(EXAMPLE_PLAN))).toEqual({ ok: true, plan: EXAMPLE_PLAN });
  });

  it.each([
    ['text that is not JSON', 'rm -rf /'],
    ['an unknown field', JSON.stringify({ ...EXAMPLE_PLAN, shell: 'sh' })],
    ['an unknown field on a step', JSON.stringify(withStep('read', { run: 'x' } as Partial<PlanStep>))],
    ['text past the bound', JSON.stringify(EXAMPLE_PLAN) + ' '.repeat(MOST_PLAN_LENGTH)],
    ['more links than any plan holds', JSON.stringify({ ...EXAMPLE_PLAN, links: Array(500).fill(EXAMPLE_PLAN.links[0]) })],
    ['a setting that is an object', JSON.stringify(withStep('read', { settings: { a: {} } as never }))],
  ])('answers a finding for %s', (_name, text) => {
    expect(readPlan(text)).toEqual({ ok: false, findings: [{ code: 'malformed' }] });
  });
});

describe('checkPlan', () => {
  it('passes the example and counts its worst-case cost', () => {
    const checked = checkPlan(EXAMPLE_PLAN, EXAMPLE_CONTEXT);
    expect(checked.ok && checked.worstCaseUnits).toBe(4);
    expect(checked.ok && checked.steps.map((step) => step.id)).toEqual(['every-day', 'read', 'summarise', 'render', 'approve', 'send']);
  });

  it('refuses a capability the catalogue does not hold, and a version it does not have', () => {
    expect(codes(withStep('read', { capability: 'rows.delete' }))).toContain('unknown-capability');
    expect(codes(withStep('read', { version: 2 }))).toContain('unknown-capability');
    expect(codes(withStep('read', { capability: '__proto__' }))).toContain('unknown-capability');
  });

  it('refuses a capability this organisation may not use', () => {
    const allowed = EXAMPLE_CONTEXT.allowed.filter((id) => id !== 'email.send');
    expect(codes(EXAMPLE_PLAN, { ...EXAMPLE_CONTEXT, allowed })).toEqual(['disallowed-capability']);
  });

  it('refuses arbitrary code and arbitrary addresses, wherever a plan puts them', () => {
    expect(codes(withStep('read', { capability: 'shell.run' }))).toContain('arbitrary-code');
    expect(codes(withStep('read', { settings: { maxRows: 5, command: 'ls' } }))).toContain('arbitrary-code');
    expect(codes(withStep('send', { settings: { subject: 'https://example.invalid/hook' } }))).toContain('arbitrary-address');
    expect(codes(withStep('send', { destination: 'mailto:someone' }))).toContain('arbitrary-address');
    expect(codes(withStep('summarise', { settings: { fields: ['//example.invalid'] } }))).toContain('arbitrary-address');
  });

  it('refuses settings outside the capability’s own', () => {
    expect(codes(withStep('read', { settings: { maxRows: 100_000 } }))).toEqual(['bad-settings']);
    expect(codes(withStep('read', { settings: {} }))).toEqual(['bad-settings']);
  });

  it('refuses another organisation’s connection and destination exactly as one that does not exist', () => {
    const other = '00000000-0000-4000-8000-000000000002';
    const context: BuilderContext = {
      ...EXAMPLE_CONTEXT,
      connections: [...EXAMPLE_CONTEXT.connections, { id: 'conn-theirs', org: other, family: 'sheets' }],
      destinations: [...EXAMPLE_CONTEXT.destinations, { id: 'dest-theirs', org: other, kind: 'email' }],
    };
    for (const id of ['conn-theirs', 'conn-nowhere']) {
      expect(codes(withStep('read', { connection: id }), context)).toEqual(['unauthorised-reference']);
    }
    expect(codes(withStep('send', { destination: 'dest-theirs' }), context)).toEqual(['unauthorised-reference']);
  });

  it('refuses a reference of the wrong kind, a missing one and one the capability does not take', () => {
    expect(codes(withStep('read', { connection: 'conn-mail' }))).toEqual(['wrong-reference']);
    expect(codes(withStep('read', { connection: undefined }))).toEqual(['missing-input']);
    expect(codes(withStep('send', { destination: undefined }))).toEqual(['missing-input']);
    expect(codes(withStep('render', { destination: 'dest-ops' }))).toEqual(['wrong-reference']);
  });

  it('refuses a cycle', () => {
    const links = [...EXAMPLE_PLAN.links, { from: 'approve', to: 'approve', input: 'document' }];
    expect(codes({ ...EXAMPLE_PLAN, links })).toContain('cycle');
  });

  it('refuses a missing input, two sources for one input, a type mismatch and a link to nowhere', () => {
    const [first, ...rest] = EXAMPLE_PLAN.links;
    expect(codes({ ...EXAMPLE_PLAN, links: rest })).toEqual(['missing-input']);
    expect(codes({ ...EXAMPLE_PLAN, links: [...EXAMPLE_PLAN.links, first!] })).toEqual(['duplicate-input']);
    const crossed = EXAMPLE_PLAN.links.map((link) => (link.to === 'render' ? { ...link, from: 'read' } : link));
    expect(codes({ ...EXAMPLE_PLAN, links: crossed })).toEqual(['type-mismatch']);
    expect(codes({ ...EXAMPLE_PLAN, links: [...EXAMPLE_PLAN.links, { from: 'ghost', to: 'read', input: 'x' }] })).toEqual(['unknown-link']);
    expect(codes({ ...EXAMPLE_PLAN, links: [...EXAMPLE_PLAN.links, { from: 'read', to: 'send', input: 'x' }] })).toEqual(['unknown-link']);
  });

  it('refuses two steps of one name', () => {
    expect(codes({ ...EXAMPLE_PLAN, steps: [...EXAMPLE_PLAN.steps, EXAMPLE_PLAN.steps[0]!] })).toContain('duplicate-step');
  });

  it('refuses excess fan-out, too many steps and a cost over the ceiling', () => {
    const renders = (count: number): Plan => {
      const ids = Array.from({ length: count }, (_, at) => `render-${at}`);
      return {
        ...EXAMPLE_PLAN,
        steps: [...EXAMPLE_PLAN.steps, ...ids.map((id) => ({ ...EXAMPLE_PLAN.steps[3]!, id }))],
        links: [...EXAMPLE_PLAN.links, ...ids.map((to) => ({ from: 'summarise', to, input: 'summary' }))],
      };
    };
    const roomy = { ...EXAMPLE_CONTEXT, ceilingUnits: 1_000 };
    expect(codes(renders(3), roomy)).toEqual([]);
    expect(codes(renders(4), roomy)).toEqual(['fan-out']);
    expect(codes(renders(15), roomy)).toContain('too-many-steps');
    expect(codes(EXAMPLE_PLAN, { ...EXAMPLE_CONTEXT, ceilingUnits: 3 })).toEqual(['over-ceiling']);
    expect(codes(EXAMPLE_PLAN, { ...EXAMPLE_CONTEXT, ceilingUnits: Number.NaN })).toEqual(['over-ceiling']);
  });
});
