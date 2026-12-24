import { capabilityOf, isCapabilityId, type Capability, type CapabilityId } from './catalog';
import type { Finding, FindingCode } from './findings';
import { runOrder } from './graph';
import type { Plan, PlanLink, PlanStep } from './plan';
import { capabilityFor, stepFindings, type BuilderContext } from './step-checks';

export type { Finding, FindingCode } from './findings';
export type { BuilderContext } from './step-checks';

const MOST_STEPS = 20;
const MOST_FAN_OUT = 4;

/** A step that passed, with its capability, in the order it runs. */
export type CheckedStep = PlanStep & { readonly capability: CapabilityId; readonly does: Capability };

export type Checked =
  | { readonly ok: true; readonly plan: Plan; readonly steps: readonly CheckedStep[]; readonly worstCaseUnits: number }
  | { readonly ok: false; readonly findings: readonly Finding[] };

function linkCode(link: PlanLink, steps: ReadonlyMap<string, PlanStep>): FindingCode | null {
  const from = steps.get(link.from);
  const to = steps.get(link.to);
  if (from === undefined || to === undefined) return 'unknown-link';
  const source = capabilityFor(from);
  const target = capabilityFor(to);
  // an unknown capability is its own finding, and there is nothing to compare its links with
  if (source === null || target === null) return null;
  if (!Object.hasOwn(target.inputs, link.input)) return 'unknown-link';
  return target.inputs[link.input] === source.output ? null : 'type-mismatch';
}

function inputFindings(step: PlanStep, links: readonly PlanLink[]): Finding[] {
  const ports = Object.keys(capabilityFor(step)?.inputs ?? {});
  return ports.flatMap((port) => {
    const count = links.filter((link) => link.to === step.id && link.input === port).length;
    if (count === 1) return [];
    return [{ code: count === 0 ? 'missing-input' : 'duplicate-input', step: step.id } satisfies Finding];
  });
}

function graphFindings(plan: Plan): Finding[] {
  const steps = new Map(plan.steps.map((step) => [step.id, step]));
  const findings: Finding[] = [];
  if (steps.size !== plan.steps.length) findings.push({ code: 'duplicate-step' });
  if (plan.steps.length > MOST_STEPS) findings.push({ code: 'too-many-steps' });
  for (const link of plan.links) {
    const code = linkCode(link, steps);
    if (code !== null) findings.push({ code, step: link.to });
  }
  for (const step of steps.values()) {
    findings.push(...inputFindings(step, plan.links));
    if (plan.links.filter((link) => link.from === step.id).length > MOST_FAN_OUT) findings.push({ code: 'fan-out', step: step.id });
  }
  return findings;
}

/** The steps as `order` names them, each known by the catalogue: a plan with no finding has no step that is not. */
function inOrder(steps: readonly PlanStep[], order: readonly string[]): CheckedStep[] {
  const named = new Map(steps.map((step) => [step.id, step]));
  return order.flatMap((id) => {
    const step = named.get(id);
    if (step === undefined || !isCapabilityId(step.capability)) return [];
    return [{ ...step, capability: step.capability, does: capabilityOf(step.capability) }];
  });
}

/** Every step runs once a run, so the worst case is the sum. A ceiling that is not a number admits nothing. */
function costOf(plan: Plan): number {
  return plan.steps.reduce((sum, step) => sum + (capabilityFor(step)?.worstCaseUnits ?? 0), 0);
}

/** Judges a plan against the catalogue and what the organisation owns. All findings at once, never an exception. */
export function checkPlan(plan: Plan, context: BuilderContext): Checked {
  const findings = [...plan.steps.flatMap((step) => stepFindings(step, context)), ...graphFindings(plan)];
  const order = runOrder([...new Set(plan.steps.map((step) => step.id))], plan.links);
  if (order === null) findings.push({ code: 'cycle' });
  const worstCaseUnits = costOf(plan);
  if (!(worstCaseUnits <= context.ceilingUnits)) findings.push({ code: 'over-ceiling' });
  if (findings.length > 0 || order === null) return { ok: false, findings };
  return { ok: true, plan, worstCaseUnits, steps: inOrder(plan.steps, order) };
}
