import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { buildRelease } from '@/lib/products/profiles/build';
import { managedPackage, portablePackage, readPackage, readSetup, SETUP_FILE, type ProductPackage } from '@/lib/products/profiles/package';
import { portableDocument } from '@/lib/products/profiles/profile';
import { scanPackage } from '@/lib/products/profiles/scan';
import { POINTS, type ProductDocument, type Step } from '@/lib/products/profiles/source';
import { PLANTED } from '@/test/planted';
import { SHORTS_DOCUMENT } from '@/test/releases';

import { SHORTS_SOURCE } from './release-source';

/**
 * Long to Shorts in its two builds, read step by step from the real workflow file (`NewVisionRust/MASTER-PLAN.md` §7).
 * Nothing here runs the workflow: what a fresh engine makes of the portable one is still to be seen on one, by hand.
 */

const FILE = JSON.parse(readFileSync(fileURLToPath(new URL('./n8n-workflow.json', import.meta.url)), 'utf8')) as ProductDocument;

function portable(): { document: ProductDocument; pack: ProductPackage } {
  const built = portableDocument(SHORTS_SOURCE);
  if (!built.ok) throw new Error(`${built.why}: ${built.at}`);
  const pack = portablePackage(SHORTS_SOURCE, built.document);
  return { document: pack.files['workflow.json'] as ProductDocument, pack };
}

const { document, pack } = portable();
const owned = new Set(POINTS.flatMap((point) => SHORTS_SOURCE.points[point]));
const isNote = ({ type }: Step): boolean => type === 'n8n-nodes-base.stickyNote';
const kindOf = ({ type }: Step): string => type.replace('n8n-nodes-base.', '');
const named = (name: string): Step => {
  const step = document.nodes.find((node) => node.name === name);
  if (step === undefined) throw new Error(`no step named ${name}`);
  return step;
};
/** The portable package with one step written otherwise. */
const withStep = (index: number, step: Step): ProductPackage => ({
  files: { ...pack.files, 'workflow.json': { ...document, nodes: document.nodes.map((node, at) => (at === index ? step : node)) } },
});

/** Every step a run started at `from` can come to, some outputs held shut. */
function reached(from: readonly string[], shut: { readonly [step: string]: number } = {}): ReadonlySet<string> {
  const seen = new Set(from);
  for (const name of seen) {
    const open = (document.connections[name]?.main ?? []).filter((_links, output) => shut[name] !== output);
    for (const { node } of open.flat()) seen.add(node);
  }
  return seen;
}

describe('the managed build', () => {
  it('is the workflow file, to the last member', () => {
    expect(managedPackage(SHORTS_SOURCE)).toEqual({ files: { 'workflow.json': FILE } });
  });

  it('would never pass for a portable one', () => {
    const kinds = new Set(scanPackage({ files: { ...pack.files, 'workflow.json': FILE } }, SHORTS_SOURCE).map(({ kind }) => kind));
    expect([...kinds].sort()).toEqual(['connection-id', 'credential-id', 'internal-helper', 'webhook']);
  });
});

describe('the portable build, step by step', () => {
  it('has every step no point owns exactly as the file has it, but for what ties it to one engine', () => {
    const core = FILE.nodes.filter(({ name }) => !owned.has(name));
    expect(core).toHaveLength(FILE.nodes.length - owned.size);
    for (const { credentials: _credentials, webhookId: _webhookId, ...step } of core) expect(named(step.name), step.name).toEqual(step);
    for (const { name } of core) expect(document.connections[name], name).toEqual(FILE.connections[name]);
  });

  it('holds nothing the scan knows', () => {
    expect(scanPackage(pack, SHORTS_SOURCE)).toEqual([]);
  });

  it('is refused at the very step where a credential or a webhook’s id is left', () => {
    const tied = FILE.nodes.filter(({ name, credentials, webhookId }) => !owned.has(name) && (credentials ?? webhookId) !== undefined);
    expect(tied.length).toBeGreaterThan(30);
    for (const step of tied) {
      const index = document.nodes.findIndex(({ name }) => name === step.name);
      const places = new Set(scanPackage(withStep(index, step), SHORTS_SOURCE).map(({ at }) => at.split('/').slice(0, 4).join('/')));
      const expected = ['credentials', 'webhookId'].filter((member) => step[member] !== undefined);
      expect([...places].sort(), step.name).toEqual(expected.map((member) => `workflow.json/nodes/${index}/${member}`));
    }
  });

  it('is refused at the very step where a door of the dashboard is left', () => {
    const doors = FILE.nodes.filter((step) => ['webhook', 'respondToWebhook'].includes(kindOf(step)));
    expect(doors).toHaveLength(12);
    for (const door of doors) expect(scanPackage(withStep(0, door), SHORTS_SOURCE), door.name).toContainEqual({ kind: 'internal-helper', at: 'workflow.json/nodes/0/type' });
  });

  it('is refused wherever a pass, a key, a host, an id or a log is written into a note or a step', () => {
    for (const name of ['Note: the ledger', 'Recipe', 'Hook craft', 'Open the run']) {
      const index = document.nodes.findIndex((step) => step.name === name);
      for (const text of Object.values(PLANTED).flatMap((kind) => Object.values(kind))) {
        const step = { ...named(name), parameters: { ...named(name).parameters, options: { note: `As before: ${text}` } } };
        const places = scanPackage(withStep(index, step), SHORTS_SOURCE).map(({ at }) => at);
        expect(places, `${name}: ${text}`).toContain(`workflow.json/nodes/${index}/parameters/options/*`);
      }
    }
  });

  it('asks for a connection of the customer’s own at every step that signs in, and at no other', () => {
    const signsIn = document.nodes.filter(({ parameters }) =>
      Object.entries(parameters).some(([name, value]) => ['authentication', 'incomingAuthentication'].includes(name) && value !== 'none'),
    );
    const setup = readSetup(pack.files[SETUP_FILE]);
    expect(setup?.connections.map(({ type, name }) => [type, name]).sort()).toEqual([
      ['httpBasicAuth', 'Form login'],
      ['httpHeaderAuth', 'UwU media key'],
      ['httpHeaderAuth', 'Your delivery key'],
      ['jwtAuth', 'UwU resume key'],
    ]);
    expect(setup?.connections.flatMap(({ nodes }) => nodes).sort()).toEqual(signsIn.map(({ name }) => name).sort());
  });
});

describe('a release of it', () => {
  it('holds both builds, and says of each thing a copy goes without exactly why', async () => {
    const functions = ['clip-hook', 'clip-words', 'thumbnail-idea', 'thumbnail-scene'];
    const built = await buildRelease(SHORTS_SOURCE, { ...SHORTS_DOCUMENT, functions, signer: 'unsigned' });
    if (!built.ok) throw new Error(built.why);
    const { manifest } = built.release;
    expect(manifest.artifacts.map(({ name }) => name)).toEqual(['managed', 'portable']);
    expect(readPackage(built.artifacts.managed)?.files['workflow.json']).toEqual(FILE);
    expect(readPackage(built.artifacts.portable)).toEqual(pack);
    expect(Object.fromEntries(manifest.limits.map(({ feature, why }) => [feature, why]))).toEqual({
      'channel-watch': 'company-side',
      dashboard: 'company-side',
      'managed-updates': 'company-side',
      publishing: 'company-side',
      'own-file': 'function-not-connected',
      ...Object.fromEntries(functions.map((id) => [id, 'function-not-connected'])),
      'youtube-link': 'source-policy',
    });
  });
});

describe('a run of the portable build', () => {
  it('starts on the customer’s own engine, and no step is left out of reach', () => {
    const starts = document.nodes.filter((step) => /trigger$/i.test(step.type)).map(({ name }) => name);
    expect(starts.sort()).toEqual(['Ask for a run', 'When this workflow fails']);
    const steps = document.nodes.filter((step) => !isNote(step)).map(({ name }) => name);
    expect(steps.filter((name) => !reached(starts).has(name))).toEqual([]);
  });

  it('never comes to a call of the company’s function: its ask carries no model and no file of the owner’s', () => {
    const asked = (named('Run requested').parameters as { assignments: { assignments: { name: string }[] } }).assignments.assignments;
    expect(asked.map(({ name }) => name)).toEqual(['body.kind', 'body.input']);
    expect(JSON.stringify(asked)).not.toMatch(/model|source/);
    const calls = document.nodes.filter(({ parameters }) => JSON.stringify(parameters).includes('.body.model.url')).map(({ name }) => name);
    expect(calls).toHaveLength(5);
    const shut = { 'Hooks asked for?': 0, 'Thumbnails asked for?': 0, 'Where does the video come from?': 1 };
    // the words stage is every run's, and is told where to ask only when the run was handed a pass (ADR-247)
    expect(calls.filter((name) => reached(['Ask for a run'], shut).has(name))).toEqual(['Read the words']);
    expect(JSON.stringify(named('Read the words').parameters)).toMatch(/spell: typeof [^?]*body\.model\?\.pass === 'string' \? \{[^}]*\} : null/);
    for (const name of ['Hooks asked for?', 'Thumbnails asked for?']) expect(JSON.stringify(named(name).parameters)).toContain('body.model?.pass');
  });

  it('keeps a line before a clip is sent and one after, sends once, and to nowhere until the customer says where', () => {
    const order = ['Clips to deliver', 'Keep the start', 'Fetch the clip', 'Clips that were read', 'Send the clip', 'Keep the receipt'];
    for (const [index, name] of order.slice(0, -1).entries()) expect(document.connections[name]?.main.flat().map(({ node }) => node), name).toEqual([order[index + 1]]);
    expect(named('Send the clip')).not.toHaveProperty('retryOnFail');
    expect(JSON.stringify(named('Where clips go').parameters)).toContain('"name":"delivery.address","value":""');
    expect(named('Ask for a run').parameters).toMatchObject({ authentication: 'basicAuth' });
  });

  it('calls a clip refused only when the other side said no: a server that broke may have kept it', () => {
    const { columns } = named('Keep the receipt').parameters as { columns: { value: { outcome: string } } };
    const said = new Function('$json', `return ${columns.value.outcome.replace(/^=\{\{ | \}\}$/g, '')}`) as (answer: object) => string;
    const outcomes = [200, 204, 401, 413, 500, 502, 504, undefined].map((statusCode) => [statusCode, said({ statusCode })]);
    expect(outcomes).toEqual([
      [200, 'delivered'],
      [204, 'delivered'],
      [401, 'refused'],
      [413, 'refused'],
      [500, 'unknown'],
      [502, 'unknown'],
      [504, 'unknown'],
      [undefined, 'unknown'],
    ]);
  });

  it('is laid out so that every step is seen, none on another', () => {
    const at = document.nodes.filter((step) => !isNote(step)).map(({ position }) => (position as [number, number]).join());
    expect(new Set(at).size).toBe(at.length);
  });
});
