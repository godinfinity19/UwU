import type { CapabilityId } from './catalog';
import type { CheckedStep } from './check';
import type { CheckedPlan } from './preview';

/**
 * Runs a checked plan on fixtures, in memory. It takes no port, so it cannot reach anything: what a step would have
 * done outside is written down as `wouldSend` and done nowhere. Each step runs once, so the plan's own bounds bound it.
 */

export const MOST_FIXTURE_ROWS = 100;

export type Fixtures = { readonly rows: readonly Readonly<Record<string, number>>[] };

export type WouldSend = { readonly step: string; readonly destination: string; readonly subject: string; readonly body: string };

export type Simulation =
  | {
      readonly ok: true;
      readonly ran: readonly string[];
      /** steps a real run would stop at until a person answers; the simulation takes the answer as yes */
      readonly wouldWaitFor: readonly string[];
      readonly wouldSend: readonly WouldSend[];
    }
  | { readonly ok: false; readonly why: 'fixtures-too-large' };

type Run = { readonly fixtures: Fixtures; readonly wouldWaitFor: string[]; readonly wouldSend: WouldSend[] };

/** The one value a step is given: every capability so far has at most one input. */
type Behaviour = (step: CheckedStep, input: unknown, run: Run) => unknown;

const BEHAVIOUR: Readonly<Record<CapabilityId, Behaviour>> = {
  'schedule.daily': () => 'tick',
  'rows.read': (step, _input, run) => run.fixtures.rows.slice(0, step.settings.maxRows as number),
  'report.summarise': (step, input) => {
    const rows = input as Fixtures['rows'];
    const fields = step.settings.fields as string[];
    return fields.map((field) => [field, rows.reduce((sum, row) => sum + (row[field] ?? 0), 0)] as const);
  },
  // the fixture renders both formats as the same lines: what is checked is what would leave, not how it looks
  'report.render': (_step, input) => (input as [string, number][]).map(([field, total]) => `${field}: ${total}`).join('\n'),
  'approval.request': (step, input, run) => {
    run.wouldWaitFor.push(step.id);
    return input;
  },
  'email.send': (step, input, run) => {
    const subject = step.settings.subject as string;
    run.wouldSend.push({ step: step.id, destination: step.destination!, subject, body: input as string });
    return 'would-send';
  },
};

export function simulate(checked: CheckedPlan, fixtures: Fixtures): Simulation {
  if (fixtures.rows.length > MOST_FIXTURE_ROWS) return { ok: false, why: 'fixtures-too-large' };
  const run: Run = { fixtures, wouldWaitFor: [], wouldSend: [] };
  const outputs = new Map<string, unknown>();
  for (const step of checked.steps) {
    const feed = checked.plan.links.find((link) => link.to === step.id);
    const behave = BEHAVIOUR[step.capability as CapabilityId];
    outputs.set(step.id, behave(step, feed && outputs.get(feed.from), run));
  }
  return { ok: true, ran: checked.steps.map((step) => step.id), wouldWaitFor: run.wouldWaitFor, wouldSend: run.wouldSend };
}
