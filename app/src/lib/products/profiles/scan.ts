import { SETUP_FILE, type ProductPackage } from './package';
import { shapeOf, TELLING_NAMES } from './scan-shape';
import { kindsIn, namesConnection, plainSecrets } from './scan-texts';
import type { ProductSource } from './source';
import { everyMember, type Held } from './walk';

/**
 * ── The scan over a finished portable package ───────────────────────────────
 *
 * It reads the package a customer would be handed, not the source it came from, and the build stands only when it finds
 * nothing (`NewVisionRust/MASTER-PLAN.md` §7). Shape first: what the product does not list is found, so a kind of leak
 * nobody thought of is refused as well. Then every text, a member's name like its value. A finding is read by people and
 * kept in logs, so it says the place and the kind and never what stands there.
 */

export type FindingKind =
  | 'unlisted-file'
  | 'unlisted-member'
  /** a step of a type the product does not ship, or a mention of the company's own code, records or environment */
  | 'internal-helper'
  | 'credential-id'
  | 'credential'
  | 'live-pass'
  | 'webhook'
  | 'private-host'
  | 'connection-id'
  | 'run-data';

export type Finding = {
  readonly kind: FindingKind;
  /** the file and the way into it, by listed names and positions; a name nobody listed is `*`, for it may be the secret */
  readonly at: string;
};

const SETUP_NAMES = [SETUP_FILE, 'connections', 'type', 'name', 'nodes'];

function placeNamer({ file, allowance: { document, settings, node, types } }: ProductSource): (path: Held['path']) => string {
  const listed = new Set([file, ...SETUP_NAMES, ...TELLING_NAMES, ...document, ...settings, ...node, ...Object.values(types).flat()]);
  // `value` is where a named pair keeps its value, whatever the pair is for
  listed.add('value');
  return (path) => path.map((part) => (typeof part === 'number' || listed.has(part) ? part : '*')).join('/');
}

/** What one member's name and text say that they may not. */
function textKinds(held: Held, hosts: readonly string[]): readonly FindingKind[] {
  const name = held.path.at(-1);
  const texts = [name, held.value].filter((text) => typeof text === 'string');
  return texts.flatMap((text) => [...kindsIn(text, hosts), ...(namesConnection(text, held) ? ['connection-id' as const] : [])]);
}

/** Everything that keeps a package from being handed over: empty for one that may be. */
export function scanPackage(pack: ProductPackage, source: ProductSource): readonly Finding[] {
  const placeOf = placeNamer(source);
  const findings = [
    ...shapeOf(pack, source).map(({ kind, path }) => ({ kind, at: placeOf(path) })),
    ...[...everyMember(pack.files)].flatMap((held) => [
      ...textKinds(held, source.allowance.hosts).map((kind) => ({ kind, at: placeOf(held.path) })),
      ...(typeof held.value === 'object' && held.value !== null ? plainSecrets(held.value) : []).map((name) => ({ kind: 'credential' as const, at: placeOf([...held.path, name]) })),
    ]),
  ];
  return [...new Map(findings.map((finding) => [`${finding.kind} ${finding.at}`, finding])).values()];
}
