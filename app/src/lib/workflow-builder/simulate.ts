import type { z } from 'zod';

import { CAPABILITIES, type CapabilityId, type ValueType } from './catalog';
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

/** What stands for each type of the catalogue in a simulation. */
type Values = {
  readonly tick: 'tick';
  readonly rows: Fixtures['rows'];
  readonly summary: readonly (readonly [field: string, total: number])[];
  readonly document: string;
  readonly receipt: 'would-send';
} & Readonly<Record<ValueType, unknown>>;

type Entry<Id extends CapabilityId> = (typeof CAPABILITIES)[Id];
type InputOf<Id extends CapabilityId> = Values[Extract<Entry<Id>['inputs'][keyof Entry<Id>['inputs']], ValueType>];

type Given<Id extends CapabilityId> = {
  readonly step: CheckedStep;
  readonly settings: z.output<Entry<Id>['settings']>;
  /** the one value a step is given: every capability so far has at most one input */
  readonly input: InputOf<Id>;
  readonly run: Run;
};

const BEHAVIOUR: { readonly [Id in CapabilityId]: (given: Given<Id>) => Values[Entry<Id>['output']] } = {
  'schedule.daily': () => 'tick',
  'rows.read': ({ settings, run }) => run.fixtures.rows.slice(0, settings.maxRows),
  'report.summarise': ({ settings, input }) =>
    settings.fields.map((field) => [field, input.reduce((sum, row) => sum + (row[field] ?? 0), 0)] as const),
  // the fixture renders both formats as the same lines: what is checked is what would leave, not how it looks
  'report.render': ({ input }) => input.map(([field, total]) => `${field}: ${total}`).join('\n'),
  'approval.request': ({ step, input, run }) => {
    run.wouldWaitFor.push(step.id);
    return input;
  },
  'email.send': ({ step, settings, input, run }) => {
    run.wouldSend.push({ step: step.id, destination: step.destination!, subject: settings.subject, body: input });
    return 'would-send';
  },
};

/** One step's work. `checkPlan` held its settings to the catalogue's shape and its input's type to its link's source. */
function behave<Id extends CapabilityId>(id: Id, step: CheckedStep, input: unknown, run: Run): unknown {
  const settings = CAPABILITIES[id].settings.parse(step.settings) as Given<Id>['settings'];
  return BEHAVIOUR[id]({ step, settings, input: input as InputOf<Id>, run });
}

export function simulate(checked: CheckedPlan, fixtures: Fixtures): Simulation {
  if (fixtures.rows.length > MOST_FIXTURE_ROWS) return { ok: false, why: 'fixtures-too-large' };
  const run: Run = { fixtures, wouldWaitFor: [], wouldSend: [] };
  const outputs = new Map<string, unknown>();
  for (const step of checked.steps) {
    const feed = checked.plan.links.find((link) => link.to === step.id);
    outputs.set(step.id, behave(step.capability, step, feed && outputs.get(feed.from), run));
  }
  return { ok: true, ran: checked.steps.map((step) => step.id), wouldWaitFor: run.wouldWaitFor, wouldSend: run.wouldSend };
}
