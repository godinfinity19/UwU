import type { DataClass } from './catalog';
import type { Checked } from './check';

export type CheckedPlan = Extract<Checked, { ok: true }>;

/** What a person is shown before approving, and what the approval is bound to. */
export type Preview = {
  readonly permissions: readonly {
    readonly step: string;
    readonly capability: string;
    readonly version: number;
    readonly reads: readonly DataClass[];
    readonly writes: readonly DataClass[];
    readonly connection: string | null;
  }[];
  readonly destinations: readonly { readonly step: string; readonly destination: string }[];
  readonly leavesServer: readonly { readonly step: string; readonly destination: string | null; readonly data: readonly DataClass[] }[];
  readonly worstCaseUnits: number;
};

export function previewOf(checked: CheckedPlan): Preview {
  const { steps, worstCaseUnits } = checked;
  return {
    permissions: steps.map((step) => ({
      step: step.id,
      capability: step.capability,
      version: step.version,
      reads: step.does.reads,
      writes: step.does.writes,
      connection: step.connection ?? null,
    })),
    destinations: steps.flatMap((step) => (step.destination === undefined ? [] : [{ step: step.id, destination: step.destination }])),
    leavesServer: steps.flatMap((step) =>
      step.does.externalEffect ? [{ step: step.id, destination: step.destination ?? null, data: step.does.reads }] : [],
    ),
    worstCaseUnits,
  };
}
