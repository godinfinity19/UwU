import { afterEach, describe, expect, it, vi } from 'vitest';

import { checkPlan } from './check';
import { EXAMPLE_CONTEXT, EXAMPLE_FIXTURES, EXAMPLE_PLAN } from '@/test/builder-example';
import { previewOf } from './preview';
import { MOST_FIXTURE_ROWS, simulate, type Fixtures } from './simulate';

const checked = checkPlan(EXAMPLE_PLAN, EXAMPLE_CONTEXT);
if (!checked.ok) throw new Error('the example must pass');

afterEach(() => vi.unstubAllGlobals());

describe('previewOf', () => {
  it('shows permissions, destinations, the worst-case cost and what leaves the server', () => {
    const preview = previewOf(checked);
    expect(preview.worstCaseUnits).toBe(4);
    expect(preview.destinations).toEqual([{ step: 'send', destination: 'dest-ops' }]);
    expect(preview.leavesServer).toEqual([{ step: 'send', destination: 'dest-ops', data: ['report-document'] }]);
    expect(preview.permissions.find((entry) => entry.step === 'read')).toEqual({
      step: 'read',
      capability: 'rows.read',
      version: 1,
      reads: ['sheet-rows'],
      writes: [],
      connection: 'conn-sheet',
    });
  });
});

describe('simulate', () => {
  it('runs the example on fixtures, records the send as would send, and sends nothing', () => {
    const network = vi.fn();
    vi.stubGlobal('fetch', network);
    const run = simulate(checked, EXAMPLE_FIXTURES);
    expect(run).toEqual({
      ok: true,
      ran: ['every-day', 'read', 'summarise', 'render', 'approve', 'send'],
      wouldWaitFor: ['approve'],
      wouldSend: [{ step: 'send', destination: 'dest-ops', subject: 'Daily report', body: 'orders: 10\nreturns: 1' }],
    });
    expect(network).not.toHaveBeenCalled();
  });

  it('gives the same answer for the same input', () => {
    expect(simulate(checked, EXAMPLE_FIXTURES)).toEqual(simulate(checked, EXAMPLE_FIXTURES));
  });

  it('reads no more rows than the step allows', () => {
    const plan = { ...EXAMPLE_PLAN, steps: EXAMPLE_PLAN.steps.map((s) => (s.id === 'read' ? { ...s, settings: { maxRows: 1 } } : s)) };
    const one = checkPlan(plan, EXAMPLE_CONTEXT);
    const run = one.ok ? simulate(one, EXAMPLE_FIXTURES) : null;
    expect(run?.ok && run.wouldSend[0]?.body).toBe('orders: 4\nreturns: 1');
  });

  it('refuses fixtures past its bound', () => {
    const many: Fixtures = { rows: Array(MOST_FIXTURE_ROWS + 1).fill({ orders: 1 }) };
    expect(simulate(checked, many)).toEqual({ ok: false, why: 'fixtures-too-large' });
  });
});
