import type { NeedId } from '@/lib/templates/catalog';

import { capabilityOf, isCapabilityId, type Capability, type CapabilityId, type DestinationKind } from './catalog';
import type { Finding, FindingCode } from './findings';
import type { PlanStep } from './plan';

/** What the server knows and the plan cannot say: who is asking, what they may use and what they own. */
export type BuilderContext = {
  readonly org: string;
  readonly ceilingUnits: number;
  readonly allowed: readonly CapabilityId[];
  readonly connections: readonly { readonly id: string; readonly org: string; readonly family: NeedId }[];
  readonly destinations: readonly { readonly id: string; readonly org: string; readonly kind: DestinationKind }[];
};

const CODE_NAMES = /^(shell|code|exec)\./;
const CODE_KEYS: ReadonlySet<string> = new Set(['command', 'cmd', 'script', 'code', 'shell', 'exec']);
const ADDRESS = /:\/\/|^\s*\/\/|^\s*(https?|ftp|file|mailto|data|javascript):/i;

/** The capability a step names, or `null` when the catalogue has no such name at that version. */
export function capabilityFor(step: PlanStep): Capability | null {
  if (!isCapabilityId(step.capability)) return null;
  const capability = capabilityOf(step.capability);
  return capability.version === step.version ? capability : null;
}

function stringsOf(step: PlanStep): string[] {
  const settings = Object.values(step.settings).flat().filter((value) => typeof value === 'string');
  return [...settings, step.connection ?? '', step.destination ?? ''];
}

function forbiddenIn(step: PlanStep): FindingCode[] {
  const codes: FindingCode[] = [];
  const runsCode = CODE_NAMES.test(step.capability) || Object.keys(step.settings).some((key) => CODE_KEYS.has(key.toLowerCase()));
  if (runsCode) codes.push('arbitrary-code');
  if (stringsOf(step).some((value) => ADDRESS.test(value))) codes.push('arbitrary-address');
  return codes;
}

/** One reference of a step against what its capability takes and what the organisation owns. */
function referenceFinding<T extends { readonly id: string; readonly org: string }>(
  named: string | undefined,
  owned: readonly T[],
  org: string,
  takes: ((item: T) => boolean) | null,
): FindingCode | null {
  if (takes === null) return named === undefined ? null : 'wrong-reference';
  if (named === undefined) return 'missing-input';
  const item = owned.find((candidate) => candidate.id === named && candidate.org === org);
  if (item === undefined) return 'unauthorised-reference';
  return takes(item) ? null : 'wrong-reference';
}

function referencesIn(step: PlanStep, capability: Capability, context: BuilderContext): FindingCode[] {
  const { connection, destinations } = capability;
  const found = [
    referenceFinding(step.connection, context.connections, context.org, connection && ((item) => item.family === connection)),
    referenceFinding(
      step.destination,
      context.destinations,
      context.org,
      destinations.length > 0 ? (item) => destinations.includes(item.kind) : null,
    ),
  ];
  return found.filter((code) => code !== null);
}

function capabilityFindings(step: PlanStep, context: BuilderContext): FindingCode[] {
  const capability = capabilityFor(step);
  if (capability === null) return ['unknown-capability'];
  const codes: FindingCode[] = (context.allowed as readonly string[]).includes(step.capability) ? [] : ['disallowed-capability'];
  if (!capability.settings.safeParse(step.settings).success) codes.push('bad-settings');
  return [...codes, ...referencesIn(step, capability, context)];
}

export function stepFindings(step: PlanStep, context: BuilderContext): Finding[] {
  return [...forbiddenIn(step), ...capabilityFindings(step, context)].map((code) => ({ code, step: step.id }));
}
