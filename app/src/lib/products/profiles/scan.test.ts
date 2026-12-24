import { describe, expect, it } from 'vitest';

import { PLANTED } from '@/test/planted';
import { SOURCE } from '@/test/product-source';

import { portablePackage, SETUP_FILE, type ProductPackage } from './package';
import { portableDocument } from './profile';
import { scanPackage, type Finding, type FindingKind } from './scan';

/**
 * The scan over a finished portable package (`NewVisionRust/MASTER-PLAN.md` §7, "Authorized files"). Its first half
 * reads the shape: anything the product does not list is refused, so what nobody thought of is refused too. Its second
 * half reads every text. A finding says where and what kind, and never repeats what it found.
 */

function clean(): ProductPackage {
  const built = portableDocument(SOURCE);
  if (!built.ok) throw new Error(built.why);
  return portablePackage(SOURCE, built.document);
}

const scan = (pack: ProductPackage) => scanPackage(pack, SOURCE);
const steps = (pack: ProductPackage) => pack.files['steps.json'] as { nodes: Record<string, unknown>[]; settings: object };

/** The clean package with its first step carrying something more. */
function withStep(members: object): ProductPackage {
  const document = steps(clean());
  return { files: { ...clean().files, 'steps.json': { ...document, nodes: [{ ...document.nodes[0], ...members }, ...document.nodes.slice(1)] } } };
}
const withDocument = (members: object): ProductPackage => ({ files: { ...clean().files, 'steps.json': { ...steps(clean()), ...members } } });
const withText = (text: string): ProductPackage => withStep({ parameters: { of: text } });

const FIRST = 'steps.json/nodes/0';

it('finds nothing in the product’s own portable package', () => {
  expect(scan(clean())).toEqual([]);
});

describe('what a package may be made of', () => {
  const shapes: readonly (readonly [string, ProductPackage, Finding])[] = [
    ['a file nobody listed', { files: { ...clean().files, 'run.sh': 'echo' } }, { kind: 'unlisted-file', at: '*' }],
    ['a stored credential', withStep({ credentials: { key: { id: 'k-1', name: 'Start key' } } }), { kind: 'credential-id', at: `${FIRST}/credentials` }],
    ['a webhook’s id', withStep({ webhookId: 'w-1' }), { kind: 'webhook', at: `${FIRST}/webhookId` }],
    ['pinned data', withDocument({ pinData: { Work: [{ json: {} }] } }), { kind: 'run-data', at: 'steps.json/pinData' }],
    ['what an engine remembers', withDocument({ staticData: {} }), { kind: 'run-data', at: 'steps.json/staticData' }],
    ['a run’s data deep in a step', withStep({ parameters: { of: { runData: {} } } }), { kind: 'run-data', at: `${FIRST}/parameters/of/runData` }],
    ['a workflow of ours to call when it fails', withDocument({ settings: { order: 'v1', errorWorkflow: 'x' } }), { kind: 'internal-helper', at: 'steps.json/settings/errorWorkflow' }],
    ['a step that runs code', withStep({ type: 'code' }), { kind: 'internal-helper', at: `${FIRST}/type` }],
    ['a member of a step nobody listed', withStep({ notes: 'x' }), { kind: 'unlisted-member', at: `${FIRST}/*` }],
    ['a parameter its type has not', withStep({ parameters: { of: 'x', command: 'x' } }), { kind: 'unlisted-member', at: `${FIRST}/parameters/*` }],
    ['a member of the document nobody listed', withDocument({ meta: {} }), { kind: 'unlisted-member', at: 'steps.json/*' }],
    ['a table named by an engine’s id', withStep({ parameters: { of: { __rl: true, mode: 'id', value: 'x' } } }), { kind: 'connection-id', at: `${FIRST}/parameters/of` }],
    ['a setup that is no setup', { files: { ...clean().files, [SETUP_FILE]: { connections: [], script: 'x' } } }, { kind: 'unlisted-member', at: SETUP_FILE }],
    ['a document that is none', { files: { ...clean().files, 'steps.json': 'x' } }, { kind: 'unlisted-member', at: 'steps.json' }],
    ['a document that is missing', { files: { [SETUP_FILE]: { connections: [] } } }, { kind: 'unlisted-member', at: 'steps.json' }],
  ];

  it.each(shapes)('refuses %s', (_name, pack, finding) => {
    expect(scan(pack)).toContainEqual(finding);
  });
});

describe('what no text in it may say', () => {
  const texts: readonly (readonly [string, string, FindingKind])[] = (
    [
      ['live-pass', PLANTED.passes],
      ['credential', PLANTED.credentials],
      ['credential-id', PLANTED.credentialIds],
      ['private-host', PLANTED.hosts],
      ['connection-id', PLANTED.connectionIds],
      ['webhook', PLANTED.webhooks],
      ['run-data', PLANTED.logs],
      ['internal-helper', PLANTED.helpers],
    ] as const
  ).flatMap(([kind, planted]) => Object.entries(planted).map(([name, text]) => [name, text, kind] as const));

  it.each(texts)('refuses %s, in a step, in a sentence, in a name and in the setup', (_name, text, kind) => {
    const setup = { connections: [{ type: 'key', name: text, nodes: ['Work'] }] };
    const places: readonly (readonly [ProductPackage, string])[] = [
      [withText(text), `${FIRST}/parameters/of`],
      [withText(`Look here: ${text}, and go on.`), `${FIRST}/parameters/of`],
      [withStep({ parameters: { of: { [text]: 'x' } } }), `${FIRST}/parameters/of/*`],
      [{ files: { ...clean().files, [SETUP_FILE]: setup } }, `${SETUP_FILE}/connections/0/name`],
    ];
    for (const [pack, at] of places) {
      const findings = scan(pack);
      expect(findings, at).toContainEqual({ kind, at });
      expect(JSON.stringify(findings)).not.toContain(text);
    }
  });

  it('refuses a secret written plainly under a name that says so, and lets a run’s own value be read there', () => {
    const named = (value: string) => scan(withStep({ parameters: { of: [{ name: 'pass', value }] } }));
    const under = (value: string) => scan(withStep({ parameters: { of: { apiKey: value } } }));
    expect(named('open sesame')).toEqual([{ kind: 'credential', at: `${FIRST}/parameters/of/0/value` }]);
    expect(under('open sesame')).toEqual([{ kind: 'credential', at: `${FIRST}/parameters/of/*` }]);
    expect(under("={{ 'open sesame' }}")).toHaveLength(1);
    expect(named("={{ $('Work').first().json.pass }}")).toEqual([]);
    expect(named('')).toEqual([]);
  });

  it('knows a step’s own id by where it stands, and lets the product’s component be called by its name', () => {
    const [id] = Object.values(PLANTED.connectionIds);
    const allowed = { ...SOURCE, allowance: { ...SOURCE.allowance, node: [...SOURCE.allowance.node, 'id'] } };
    expect(scanPackage(withStep({ id }), allowed)).toEqual([]);
    expect(scanPackage(withStep({ id: `x ${id}` }), allowed)).toEqual([{ kind: 'connection-id', at: `${FIRST}/id` }]);
    expect(scan(withText('=http://media:8080/v1/files/{{ $json.name }}'))).toEqual([]);
  });
});
