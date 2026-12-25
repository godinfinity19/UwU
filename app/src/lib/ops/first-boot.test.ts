import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase';

/**
 * What a new server is told at its first boot (ADR-206): the document the product hands the provider, held to the
 * fixture the agent's own tests read, and the one-use token in it, opened for the server under the generation its order
 * names or not at all.
 */

const state = vi.hoisted(() => ({ db: null as unknown as FakeDatabase }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));

const { firstBootDocument, hideTokens, prepareHost } = await import('./first-boot');

type Reader = { registry: string; user: string; token: string };
type Fixture = { given: { server: string; token: string; door: string; program: string; signer: string; reader: Reader }; document: string; unsigned: string };
const { given, document, unsigned } = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../../runtime/agent/tests/contract/first-boot/prepared.json', import.meta.url)), 'utf8'),
) as Fixture;
const GENERATION = 3;
/** The fixture's signer as `uwu-ops public-key` prints it, which is how the setting holds it. */
const SIGNER = Buffer.from(given.signer, 'hex').toString('base64url');
/** The fixture's reader of private images, as the setting names one. */
const READER = `${given.reader.registry} ${given.reader.user} ${given.reader.token}`;

type Written = { path: string; owner: string; permissions: string; content: string };
const filesIn = (written: string): Written[] => (JSON.parse(written.replace('#cloud-config\n', '')) as { write_files: Written[] }).write_files;

/** The journal's function answers `rows` to whoever opens an admission. */
const opens = (data: unknown): void => void (state.db.functions.ops_agent_open = () => ({ data, error: null }));

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv('OPS_AGENT_DOOR', '1');
  vi.stubEnv('DASHBOARD_URL', given.door);
  vi.stubEnv('AGENT_PROGRAM', given.program);
  vi.stubEnv('OPS_RELEASE_KEY', SIGNER);
  vi.stubEnv('OPS_REGISTRY_READER', READER);
  state.db = fakeDatabase();
  opens([{ verdict: 'opened', token: given.token }]);
});

describe('the document', () => {
  it('is the one the agent’s tests read, byte for byte', () => {
    expect(firstBootDocument(given)).toBe(document);
  });

  it('says nothing of a signer while there is none', () => {
    expect(filesIn(firstBootDocument({ ...given, signer: null }))[0]?.content).toBe(unsigned);
  });

  it('brings no sign-in to a registry while there is none', () => {
    const others = filesIn(document).filter(({ path }) => path !== '/etc/uwu-agent/registry.json');
    expect(others).toHaveLength(2);
    expect(filesIn(firstBootDocument({ ...given, reader: null }))).toEqual(others);
  });

  // Docker looks its own hub's sign-in up by this address, whatever its images are called
  it('names Docker’s own hub as Docker does', () => {
    const written = filesIn(firstBootDocument({ ...given, reader: { ...given.reader, registry: 'docker.io' } }));
    expect(JSON.parse(written[1]?.content ?? '')).toEqual({
      auths: { 'https://index.docker.io/v1/': { auth: Buffer.from(`${given.reader.user}:${given.reader.token}`).toString('base64') } },
    });
  });
});

describe('a host prepared for an order', () => {
  // sent once: a second copy of the ask, arriving late, would end the token the next attempt opened
  it('opens a token for the order’s server and generation, for the day a server may take to come up', async () => {
    expect(await prepareHost(given.server, GENERATION)).toEqual({ ok: true, data: { cloudInit: document } });
    expect(state.db.calls).toEqual([
      { client: 'admin', fn: 'ops_agent_open', args: { p_server: given.server, p_generation: GENERATION, p_minutes: 1440 } },
    ]);
  });

  it('prepares nothing while no agent may ask, and does not touch the database', async () => {
    vi.stubEnv('OPS_AGENT_DOOR', '');
    expect(await prepareHost(given.server, GENERATION)).toEqual({ ok: true, data: {} });
    expect(state.db.calls).toEqual([]);
  });

  it('opens nothing when the product has no https address of its own to tell the host', async () => {
    // the last two are addresses to a URL parser, and more than a word to the host's shell
    for (const address of ['', 'http://localhost:3000', 'dashboard.example.test', 'https://a;b.example.test', "https://a'b.example.test"]) {
      vi.stubEnv('DASHBOARD_URL', address);
      vi.stubEnv('APP_URL', address);
      expect({ address, prepared: await prepareHost(given.server, GENERATION) }).toEqual({ address, prepared: { ok: false, why: 'agent-unset' } });
    }
    expect(state.db.calls).toEqual([]);
  });

  // a server ordered with nothing to run would be paid for and never be ours to manage
  it('opens nothing when this build carries no program to give the host', async () => {
    for (const program of ['', 'unset', given.program.slice(1), given.program.toUpperCase()]) {
      vi.stubEnv('AGENT_PROGRAM', program);
      expect({ program, prepared: await prepareHost(given.server, GENERATION) }).toEqual({ program, prepared: { ok: false, why: 'agent-unset' } });
    }
    expect(state.db.calls).toEqual([]);
  });

  // the host learns whose releases it applies here or never: a door that answers later is not asked
  it('brings the host its release signer’s key, or none while none is set', async () => {
    vi.stubEnv('OPS_RELEASE_KEY', '');
    const prepared = await prepareHost(given.server, GENERATION);
    expect(prepared).toEqual({ ok: true, data: { cloudInit: firstBootDocument({ ...given, signer: null }) } });
  });

  it('opens nothing over a signer’s key that is not one, which the host would refuse whole', async () => {
    for (const key of ['unset', given.signer, SIGNER.slice(1), Buffer.alloc(32).toString('base64url')]) {
      vi.stubEnv('OPS_RELEASE_KEY', key);
      expect({ key, prepared: await prepareHost(given.server, GENERATION) }).toEqual({ key, prepared: { ok: false, why: 'agent-unset' } });
    }
    expect(state.db.calls).toEqual([]);
  });

  it('brings the host the sign-in its private images are read by, or none while none is set', async () => {
    vi.stubEnv('OPS_REGISTRY_READER', ' ');
    const prepared = await prepareHost(given.server, GENERATION);
    expect(prepared).toEqual({ ok: true, data: { cloudInit: firstBootDocument({ ...given, reader: null }) } });
  });

  // its server would be paid for, let in, and never run an image of the company's
  it('opens nothing over a reader’s setting that names nobody', async () => {
    const { registry, user, token } = given.reader;
    const wrong = [
      registry,
      `${registry} ${user}`,
      `${registry} ${user}:${token}`,
      `${registry} ${user} ${token} more`,
      `${registry}  ${user} ${token}`,
      `registry ${user} ${token}`,
      `${registry}/path ${user} ${token}`,
      `${registry}:5000 ${user} ${token}`,
      `https://${registry} ${user} ${token}`,
      `${registry.toUpperCase()} ${user} ${token}`,
      `${registry} us:er ${token}`,
      `${registry} ${user} t\u00f6ken`,
    ];
    for (const reader of wrong) {
      vi.stubEnv('OPS_REGISTRY_READER', reader);
      expect({ reader, prepared: await prepareHost(given.server, GENERATION) }).toEqual({ reader, prepared: { ok: false, why: 'agent-unset' } });
    }
    expect(state.db.calls).toEqual([]);
  });

  it('tells the host the address alone, whatever stands after it in the setting', async () => {
    vi.stubEnv('DASHBOARD_URL', `${given.door}/overview?from=mail`);
    expect(await prepareHost(given.server, GENERATION)).toEqual({ ok: true, data: { cloudInit: document } });
  });

  it('passes on why the journal opened none: the generation moved, or the server is on its way to its customer', async () => {
    for (const verdict of ['stale', 'held']) {
      opens([{ verdict, token: null }]);
      expect(await prepareHost(given.server, GENERATION)).toEqual({ ok: false, why: verdict });
    }
  });

  it('says it was not read when the database failed, or answered what this build does not know', async () => {
    for (const data of [null, [], [{ verdict: 'opened', token: null }], [{ verdict: 'opened', token: 'a1' }], [{ verdict: 'maybe', token: null }]]) {
      opens(data);
      expect({ data, prepared: await prepareHost(given.server, GENERATION) }).toMatchObject({ data, prepared: { ok: false, why: 'unread' } });
    }
    state.db.functions.ops_agent_open = () => ({ data: null, error: { code: '42883', message: 'function does not exist' } });
    expect(await prepareHost(given.server, GENERATION)).toEqual({ ok: false, why: 'unread', detail: '42883 function does not exist' });
  });
});

describe('a line that may repeat the document', () => {
  const signIn = Buffer.from(`${given.reader.user}:${given.reader.token}`).toString('base64');
  const cutIn = (secret: string, after: number): string => document.slice(0, document.indexOf(secret) + after);

  it('loses the token and the sign-in, whole or cut short, and keeps its other words', () => {
    for (const said of [document, cutIn(given.token, 40), cutIn(signIn, 30)]) {
      const line = hideTokens(`userData is not valid: ${said}`);
      expect(line).toContain('userData is not valid');
      expect(line).toContain(given.server);
      expect(line).not.toMatch(/(?:a1){4}/);
      expect(line).not.toContain(signIn.slice(0, 12));
    }
  });

  it('keeps the words a provider refuses an order in', () => {
    for (const said of ['Instance not found: /v1/compute/instances', 'imageId afecbb85-e2fc-46f0-9684-b46b1faf00bb is unavailable']) {
      expect(hideTokens(said)).toBe(said);
    }
  });
});
