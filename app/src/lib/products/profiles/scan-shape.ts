import { z } from 'zod';

import { readSetup, SETUP_FILE, type ProductPackage } from './package';
import type { FindingKind } from './scan';
import type { Allowance, ProductSource } from './source';
import { everyMember, type Held } from './walk';

/**
 * What a portable package may be made of: the first half of the scan. The product lists its files, the members of its
 * document and of a step, its types of step and each one's parameters, and whatever is not listed is found.
 */

export type Found = Held & { readonly kind: FindingKind };

/** Members that say by their name what an engine or the company left in the document, wherever they sit. */
const TELLING: { readonly [name: string]: FindingKind } = {
  credentials: 'credential-id',
  webhookId: 'webhook',
  pinData: 'run-data',
  staticData: 'run-data',
  runData: 'run-data',
  resultData: 'run-data',
  executionData: 'run-data',
  errorWorkflow: 'internal-helper',
};
export const TELLING_NAMES = Object.keys(TELLING);

const members = z.record(z.string(), z.unknown());
const link = z.strictObject({ node: z.string(), type: z.string(), index: z.number().int().nonnegative() });
const documentSchema = z.looseObject({
  name: z.string(),
  nodes: z.array(z.looseObject({ type: z.string(), parameters: members })),
  connections: z.record(z.string(), z.strictObject({ main: z.array(z.array(link)) })),
  settings: members,
});

const isTelling = (name: string): boolean => Object.hasOwn(TELLING, name);

function unlisted(value: object, listed: readonly string[], path: Held['path']): readonly Found[] {
  return Object.entries(value)
    .filter(([name]) => !listed.includes(name) && !isTelling(name))
    .map(([name, member]) => ({ kind: 'unlisted-member', path: [...path, name], value: member }));
}

function documentShape(file: string, content: unknown, { document, settings, node, types }: Allowance): readonly Found[] {
  const read = documentSchema.safeParse(content);
  if (!read.success) return [{ kind: 'unlisted-member', path: [file], value: content }];
  const steps = read.data.nodes.flatMap((step, index): readonly Found[] => {
    const path = [file, 'nodes', index];
    const parameters = Object.hasOwn(types, step.type) ? types[step.type] : undefined;
    // a type nobody listed runs code, calls another workflow of ours or does what nobody looked at
    if (parameters === undefined) return [{ kind: 'internal-helper', path: [...path, 'type'], value: step.type }];
    return [...unlisted(step, node, path), ...unlisted(step.parameters, parameters, [...path, 'parameters'])];
  });
  return [...unlisted(read.data, document, [file]), ...unlisted(read.data.settings, settings, [file, 'settings']), ...steps];
}

/** A resource an engine knows by an id of its own, where a name would find it on any engine. */
function isEngineReference(value: unknown): boolean {
  return typeof value === 'object' && value !== null && '__rl' in value && !('mode' in value && value.mode === 'name');
}

/** Everything in the package that its product does not list. */
export function shapeOf({ files }: ProductPackage, { file, allowance }: ProductSource): readonly Found[] {
  const extra = Object.entries(files)
    .filter(([name]) => name !== file && name !== SETUP_FILE)
    .map(([name, value]): Found => ({ kind: 'unlisted-file', path: [name], value }));
  const setup: readonly Found[] = readSetup(files[SETUP_FILE]) === null ? [{ kind: 'unlisted-member', path: [SETUP_FILE], value: null }] : [];
  const told = [...everyMember(files)].flatMap((held): readonly Found[] => {
    const name = held.path.at(-1);
    const kind = typeof name === 'string' && isTelling(name) ? TELLING[name] : undefined;
    return [...(kind === undefined ? [] : [{ ...held, kind }]), ...(isEngineReference(held.value) ? [{ ...held, kind: 'connection-id' as const }] : [])];
  });
  return [...extra, ...documentShape(file, files[file], allowance), ...setup, ...told];
}
