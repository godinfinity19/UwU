import { digestOf } from '@/lib/crypto/canonical';

import { checkPlan, type BuilderContext } from './check';
import type { Plan } from './plan';
import { previewOf, type CheckedPlan } from './preview';

/**
 * ── Approval of exactly what was shown (`MASTER-PLAN.md` §9) ────────────────
 *
 * An approval is bound to the organisation, the plan's revision and digest, the target and the cost ceiling, and it
 * expires. It is checked against the candidate as it stands now, checks and all, so a connection or a right taken away
 * since voids it too. The revision is one of the three guards of §10: it fences an old approval.
 *
 * It deploys nothing. Whether a customer's plan may be installed on a real engine is an open licence question
 * (`PRD-11`), so every target but the simulator is refused whatever the approval says.
 */

export const MOST_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

export type Target = { readonly kind: 'simulator' } | { readonly kind: 'engine'; readonly ref: string };

export type Candidate = { readonly plan: Plan; readonly context: BuilderContext; readonly target: Target };

type Digests = { readonly plan: string; readonly settings: string; readonly permissions: string; readonly payload: string };

export type Approval = {
  readonly org: string;
  readonly revision: number;
  readonly digests: Digests;
  readonly target: Target;
  readonly ceilingUnits: number;
  /** epoch milliseconds, exclusive */
  readonly expiresAt: number;
};

export type Voided = 'organisation' | 'revision' | 'target' | 'cost-ceiling' | 'expired' | 'checks' | keyof Digests;

export type Verdict = { readonly ok: true } | { readonly ok: false; readonly voided: readonly Voided[] };

export type DeployRefusal =
  | { readonly ok: false; readonly why: 'approval-void'; readonly voided: readonly Voided[] }
  | { readonly ok: false; readonly why: 'target-not-licensed' | 'simulator-only' };

const byName = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The plan with its steps and links in one order: their order in the text says nothing. */
function canonicalPlan(plan: Plan): Plan {
  const linkName = (link: Plan['links'][number]) => `${link.from}>${link.to}:${link.input}`;
  return {
    ...plan,
    steps: [...plan.steps].sort((a, b) => byName(a.id, b.id)),
    links: [...plan.links].sort((a, b) => byName(linkName(a), linkName(b))),
  };
}

async function digestsOf(checked: CheckedPlan): Promise<Digests> {
  const plan = canonicalPlan(checked.plan);
  const preview = previewOf(checked);
  const [whole, settings, permissions, payload] = await Promise.all([
    digestOf(plan),
    digestOf(plan.steps.map((step) => [step.id, step.settings])),
    digestOf(preview.permissions),
    digestOf([preview.destinations, preview.leavesServer]),
  ]);
  return { plan: whole, settings, permissions, payload };
}

export async function approvePlan(
  candidate: Candidate,
  now: number,
  lifetimeMs: number,
): Promise<{ readonly ok: true; readonly approval: Approval } | { readonly ok: false; readonly why: 'findings' | 'bad-lifetime' }> {
  const isBounded = Number.isFinite(now) && lifetimeMs > 0 && lifetimeMs <= MOST_LIFETIME_MS;
  if (!isBounded) return { ok: false, why: 'bad-lifetime' };
  const checked = checkPlan(candidate.plan, candidate.context);
  if (!checked.ok) return { ok: false, why: 'findings' };
  const approval: Approval = {
    org: candidate.context.org,
    revision: candidate.plan.revision,
    digests: await digestsOf(checked),
    target: candidate.target,
    ceilingUnits: candidate.context.ceilingUnits,
    expiresAt: now + lifetimeMs,
  };
  return { ok: true, approval };
}

function sameTarget(a: Target, b: Target): boolean {
  return a.kind === 'engine' ? b.kind === 'engine' && a.ref === b.ref : b.kind === 'simulator';
}

/** What differs that can be told without reading the plan's contents. */
function changedTerms(approval: Approval, { plan, context, target }: Candidate, now: number): Voided[] {
  const changes: readonly (readonly [Voided, boolean])[] = [
    ['organisation', approval.org !== context.org],
    ['revision', approval.revision !== plan.revision],
    ['target', !sameTarget(approval.target, target)],
    ['cost-ceiling', approval.ceilingUnits !== context.ceilingUnits],
    ['expired', !(now < approval.expiresAt)],
  ];
  return changes.filter(([, changed]) => changed).map(([name]) => name);
}

export async function verifyApproval(approval: Approval, candidate: Candidate, now: number): Promise<Verdict> {
  const voided = changedTerms(approval, candidate, now);
  const checked = checkPlan(candidate.plan, candidate.context);
  if (!checked.ok) voided.push('checks');
  else {
    const digests = await digestsOf(checked);
    const names = ['plan', 'settings', 'permissions', 'payload'] as const;
    voided.push(...names.filter((name) => digests[name] !== approval.digests[name]));
  }
  return voided.length === 0 ? { ok: true } : { ok: false, voided };
}

/** There is no successful answer yet: no real target is licensed, and the simulator is not a deployment. */
export async function requestDeploy(approval: Approval, candidate: Candidate, now: number): Promise<DeployRefusal> {
  const verdict = await verifyApproval(approval, candidate, now);
  if (!verdict.ok) return { ok: false, why: 'approval-void', voided: verdict.voided };
  return { ok: false, why: candidate.target.kind === 'simulator' ? 'simulator-only' : 'target-not-licensed' };
}
