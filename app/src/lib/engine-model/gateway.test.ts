import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { EditorAsk, EditorError, EditorModel } from '@/lib/editor/port';
import { editorFail, editorOk } from '@/lib/editor/port';
import { UPLOAD_LIMITER } from '@/lib/guardrails/edge-limiter';
import { _clearRateLimits } from '@/lib/guardrails/rate-limit';
import { fakeRooms } from '@/test/fake-rooms';
import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase';

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';
const CONN = '33333333-3333-4333-8333-333333333333';
const NOW = Date.UTC(2026, 11, 15, 14, 0, 0);

type Scripted = EditorModel & { readonly asks: EditorAsk[] };
const state: { db: FakeDatabase; model: Scripted | null } = { db: fakeDatabase(), model: null };

const { told, worker } = vi.hoisted(() => ({ told: [] as unknown[][], worker: { env: null as Record<string, unknown> | null } }));
vi.mock('@opennextjs/cloudflare', () => ({
  getCloudflareContext: () => {
    if (!worker.env) throw new Error('not running on a Worker');
    return { env: worker.env };
  },
}));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => told.push(args) }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/crypto/encryption', () => ({
  encryptSecret: (plain: string) => `sealed(${plain})`,
  decryptSecret: (sealed: string) => {
    const opened = /^sealed\((.*)\)$/s.exec(sealed);
    if (!opened?.[1]) throw new Error('Invalid ciphertext format.');
    return opened[1];
  },
}));
vi.mock('@/lib/editor/router', () => ({ editorFor: async () => state.model, editorReady: () => state.model !== null }));
vi.mock('@/lib/urls', () => ({ dashboardUrl: () => 'https://dashboard.example.com' }));

const { answerModelAsk, KNOCKS_A_MINUTE, withinKnocks } = await import('./gateway');
const { SOUND_MAX_BYTES } = await import('./answer');
type GatewayAnswer = Awaited<ReturnType<typeof answerModelAsk>>;
/** The JSON an answer carries: every hook is answered in JSON. */
const bodyOf = (answer: GatewayAnswer): Readonly<Record<string, unknown>> => {
  if (!('body' in answer)) throw new Error('the gateway answered a picture');
  return answer.body;
};
const { sealPass } = await import('./pass');

const isError = (value: unknown): value is EditorError => typeof value === 'object' && value !== null && 'kind' in value && 'detail' in value;
function scripted(answers: readonly unknown[]): Scripted {
  const left = [...answers];
  const asks: EditorAsk[] = [];
  return {
    provider: 'gemini',
    hears: true,
    asks,
    async ask(ask) {
      asks.push(ask);
      const next = left.shift();
      if (next === undefined) throw new Error(`the script ran out at ask ${asks.length}`);
      return isError(next) ? editorFail(next) : editorOk({ json: next, model: `${ask.role}-model`, usage: { input: 10, output: 5 } });
    },
  };
}

/** The first page of an Ogg file: `OggS`, then the rest of a page header. */
const OGG = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 2, ...new Array<number>(26).fill(0)]);
const SAID = 'أنا سبت الشغل في يوم واحد، ومحدش صدق اللي حصل بعدها.';
const LINE = 'ساب شغله ليه؟';
const LINES = { n: 2, seconds: 183.7, lines: [{ i: 1, from: 0, to: 2.5, text: 'أهلا بيكم' }, { i: 2, from: 2.5, to: 6, text: 'أنا سبت الشغل في يوم واحد' }, { i: 3, from: 6, to: 9.5, text: 'ومحدش صدق اللي حصل بعدها' }] };
const CRAFT = 'FIND THE STRONGEST MOMENT\nTake the turn.';
const draft = (hook: string) => ({ heard: { language: 'ar-EG', said: SAID, about: 'واحد ساب شغله فجأة.' }, peak: { from: 2, to: 3, why: 'the turn' }, hook });
const pass = { faithful: true, safe: true, why: 'ok' };

function form(fields: { pass?: string; shape?: string; craft?: string; lines?: string; sound?: Uint8Array | string } = {}): FormData {
  const data = new FormData();
  data.set('pass', fields.pass ?? sealPass(ORG, CONN, NOW));
  data.set('shape', fields.shape ?? 'hook');
  data.set('craft', fields.craft ?? CRAFT);
  data.set('lines', fields.lines ?? JSON.stringify(LINES));
  const sound = fields.sound ?? OGG;
  if (typeof sound === 'string') data.set('sound', sound);
  else data.set('sound', new Blob([sound], { type: 'audio/ogg' }), 'clip-2-sound.ogg');
  return data;
}

beforeEach(() => {
  worker.env = null;
  _clearRateLimits();
  state.db = fakeDatabase();
  state.db.tables.engine_connections = [
    { id: CONN, org_id: ORG, engine: 'n8n' },
    { id: '44444444-4444-4444-8444-444444444444', org_id: OTHER_ORG, engine: 'n8n' },
  ];
  state.model = scripted([draft(LINE), pass]);
});

describe('the model\'s gateway for an engine\'s workflow (ADR-166)', () => {
  it('writes a clip\'s hook from its sound and its lines on the platform\'s model, in the media service\'s own shape', async () => {
    const answer = await answerModelAsk(form(), NOW);
    expect(answer).toEqual({
      status: 200,
      body: { n: 2, hook: LINE, destination: 'الحلقة كاملة بالقناة', language: 'ar', held: null, peak: { from: 2, to: 3 } },
    });
    const [write] = state.model?.asks ?? [];
    expect(write?.parts[0]).toEqual({ kind: 'sound', bytes: OGG, type: 'audio/ogg' });
    expect(write?.instructions).toContain(CRAFT);
    expect(write?.instructions).toContain('about 3 minutes');
  });

  it('hands a line the room held as the plain line: an empty hook and the room\'s own destination', async () => {
    state.model = scripted([draft('اضغط على الرابط'), { kind: 'unavailable', detail: 'overloaded' }, { kind: 'unavailable', detail: 'overloaded' }]);
    const answer = await answerModelAsk(form(), NOW);
    expect(answer.status).toBe(200);
    expect(bodyOf(answer)).toMatchObject({ n: 2, hook: '', destination: 'الحلقة كاملة بالقناة', held: 'promise' });
  });

  it('puts a clip\'s misspelt caption words right from its sound and its lines, and answers the changed lines alone (ADR-247)', async () => {
    const heard = { ...LINES, lines: [{ i: 1, from: 0, to: 2.5, text: 'هنبدأ النهارده بالكراءة' }, { i: 2, from: 2.5, to: 6, text: 'وكل واحد يسمع بنفسه' }] };
    state.model = scripted([{ corrections: [{ line: 1, heard: 'بالكراءة', right: 'بالقراءة' }, { line: 2, heard: 'يسمع', right: 'يقرا' }] }]);
    expect(await answerModelAsk(form({ shape: 'spelling', lines: JSON.stringify(heard) }), NOW)).toEqual({
      status: 200,
      body: { n: 2, lines: [{ i: 1, text: 'هنبدأ النهارده بالقراءة' }], corrected: 1, refused: 1 },
    });
    expect(state.model?.asks[0]?.parts[0]).toEqual({ kind: 'sound', bytes: OGG, type: 'audio/ogg' });
  });

  it('refuses a correction\'s sound or lines it cannot read, an empty seat, and a model that did not answer, and logs no word', async () => {
    const lines = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const ask = (fields: Parameters<typeof form>[0]) => answerModelAsk(form({ shape: 'spelling', ...fields }), NOW);
    expect(await ask({ sound: 'no file' })).toEqual({ status: 400, body: { refused: 'sound' } });
    expect(await ask({ lines: '{"n":1}' })).toEqual({ status: 400, body: { refused: 'lines' } });
    state.model = scripted([{ kind: 'unavailable', detail: 'overloaded' }]);
    expect(await ask({})).toEqual({ status: 502, body: { refused: 'model' } });
    state.model = scripted([{ corrections: [{ line: 2, heard: 'الشغل', right: 'البيت' }] }]);
    expect((await ask({})).status).toBe(200);
    state.model = null;
    expect(await ask({})).toEqual({ status: 503, body: { refused: 'seat' } });
    expect(JSON.stringify(lines.mock.calls)).not.toMatch(/الشغل|البيت/);
  });

  it('refuses a request without a pass, with one it cannot open, and with one that ran out, and asks the model nothing', async () => {
    for (const sealed of ['', 'v2.k.iv.tag.data', sealPass(ORG, CONN, NOW - 4 * 60 * 60 * 1000)]) {
      expect(await answerModelAsk(form({ pass: sealed }), NOW)).toEqual({ status: 401, body: { refused: 'pass' } });
    }
    expect(state.model?.asks).toEqual([]);
  });

  it('refuses a pass whose connection is gone, is another organisation\'s, or is no n8n engine', async () => {
    const elsewhere = sealPass(ORG, '44444444-4444-4444-8444-444444444444', NOW);
    const gone = sealPass(ORG, '55555555-5555-4555-8555-555555555555', NOW);
    expect((await answerModelAsk(form({ pass: elsewhere }), NOW)).status).toBe(403);
    expect((await answerModelAsk(form({ pass: gone }), NOW)).status).toBe(403);
    state.db.tables.engine_connections = [{ id: CONN, org_id: ORG, engine: 'make' }];
    expect(await answerModelAsk(form(), NOW)).toEqual({ status: 403, body: { refused: 'connection' } });
    expect(state.model?.asks).toEqual([]);
  });

  it('refuses another shape, a sound that is no Ogg file or larger than any clip\'s sound, a long craft, and lines it cannot read', async () => {
    const tooBig = new Uint8Array(SOUND_MAX_BYTES + 1);
    tooBig.set(OGG);
    const refusals: [Parameters<typeof form>[0], string][] = [
      [{ shape: 'cover' }, 'shape'],
      [{ sound: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) }, 'sound'],
      [{ sound: 'OggS' + 'x'.repeat(40) }, 'sound'],
      [{ sound: new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x41, 0x56, 0x45, ...new Array<number>(20).fill(0)]) }, 'sound'],
      [{ sound: tooBig }, 'sound'],
      [{ craft: 'x'.repeat(8001) }, 'craft'],
      [{ lines: 'not json' }, 'lines'],
      [{ lines: JSON.stringify({ ...LINES, n: 10 }) }, 'lines'],
      [{ lines: JSON.stringify({ ...LINES, lines: [] }) }, 'lines'],
      [{ lines: JSON.stringify({ ...LINES, lines: [{ i: 1, from: 0, to: 2, text: 'x'.repeat(401) }] }) }, 'lines'],
    ];
    for (const [fields, word] of refusals) expect(await answerModelAsk(form(fields), NOW)).toEqual({ status: 400, body: { refused: word } });
    expect(state.model?.asks).toEqual([]);
  });

  it('says the seat is empty, or that the writer did not answer, and never hands a line nobody wrote', async () => {
    state.model = null;
    expect(await answerModelAsk(form(), NOW)).toEqual({ status: 503, body: { refused: 'seat' } });
    told.length = 0;
    state.model = scripted([{ kind: 'unauthorized', detail: 'API key not valid' }]);
    expect(await answerModelAsk(form(), NOW)).toEqual({ status: 502, body: { refused: 'model' } });
    expect(told).toEqual([['writer.refused', expect.stringContaining('unauthorized: API key not valid'), 'error', { kind: 'unauthorized' }]]);
  });

  it('keeps every address to its knocks, whatever it carries, and counts another address apart', async () => {
    for (let knock = 0; knock < KNOCKS_A_MINUTE; knock += 1) expect(await withinKnocks('203.0.113.7')).toBe(true);
    expect(await withinKnocks('203.0.113.7')).toBe(false);
    expect(await withinKnocks('198.51.100.9')).toBe(true);
  });

  it('has knocks enough for two videos of six hours whose sounds one server sends at the same moment', () => {
    expect(KNOCKS_A_MINUTE).toBeGreaterThanOrEqual(2 * 36);
  });

  it('counts them on a shared counter that takes as many in a minute, in both Workers', async () => {
    const asked: string[] = [];
    const limiter = { limit: async ({ key }: { key: string }) => (asked.push(key), { success: asked.length < 2 }) };
    worker.env = { [UPLOAD_LIMITER]: limiter };
    expect([await withinKnocks('203.0.113.7'), await withinKnocks('203.0.113.7')]).toEqual([true, false]);
    expect(new Set(asked)).toEqual(new Set(['engine-model:address:203.0.113.7']));
    type Counter = { name: string; simple: { limit: number; period: number } };
    for (const file of ['wrangler.jsonc', 'wrangler.production.jsonc']) {
      const path = fileURLToPath(new URL(`../../../${file}`, import.meta.url));
      const { config } = ts.parseConfigFileTextToJson(path, readFileSync(path, 'utf8')) as { config?: { ratelimits?: Counter[] } };
      expect(config?.ratelimits?.find((entry) => entry.name === UPLOAD_LIMITER)?.simple, file).toEqual({ limit: KNOCKS_A_MINUTE, period: 60 });
    }
  });

  it('keeps every run\'s pass to its allowance', async () => {

    const sealed = sealPass(ORG, CONN, NOW);
    state.model = null;
    for (let ask = 0; ask < 20; ask += 1) expect((await answerModelAsk(form({ pass: sealed }), NOW)).status).toBe(503);
    expect(await answerModelAsk(form({ pass: sealed }), NOW)).toEqual({ status: 429, body: { refused: 'allowance' } });
    expect((await answerModelAsk(form(), NOW)).status).toBe(503);
  });

  it('keeps a run and its organisation to one count across the isolates their requests reach (W-183)', async () => {
    worker.env = { LIVE_ROOM: fakeRooms().binding };
    state.model = null;
    /** One ask on an isolate that has counted nothing yet. */
    const elsewhere = async (sealed: string): Promise<number> => {
      _clearRateLimits();
      return (await answerModelAsk(form({ pass: sealed }), NOW)).status;
    };
    const runs = [1, 2, 3, 4].map(() => sealPass(ORG, CONN, NOW));
    for (const sealed of runs.slice(0, 3)) {
      for (let ask = 0; ask < 20; ask += 1) expect(await elsewhere(sealed)).toBe(503);
    }
    // the first run has asked its twenty, and the organisation's sixty are spent for a fourth run too
    expect(await elsewhere(runs[0] ?? '')).toBe(429);
    expect(await elsewhere(runs[3] ?? '')).toBe(429);
    expect(await elsewhere(sealPass(OTHER_ORG, '44444444-4444-4444-8444-444444444444', NOW))).toBe(503);
  });

  it('hears a long video’s chunks under allowances of their own, which leave the hooks theirs (ADR-173)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const chunk = (sealed: string): FormData => {
      const data = new FormData();
      data.set('pass', sealed);
      data.set('shape', 'words');
      data.set('n', '1');
      data.set('sound', new Blob([new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0])], { type: 'audio/mpeg' }), 'hear-1.mp3');
      return data;
    };
    const sealed = sealPass(ORG, CONN, NOW);
    // off the Worker there is no recogniser: every chunk passes its allowances and is answered `listener`
    for (let ask = 0; ask < 80; ask += 1) expect(await answerModelAsk(chunk(sealed), NOW)).toEqual({ status: 503, body: { refused: 'listener' } });
    expect(await answerModelAsk(chunk(sealed), NOW)).toEqual({ status: 429, body: { refused: 'allowance' } });
    expect((await answerModelAsk(form(), NOW)).status).toBe(200);
  });

  it('counts a clip\'s spelling apart, so that corrections never take a hook\'s place (ADR-247)', async () => {
    state.model = null;
    const runs = [1, 2, 3, 4].map(() => sealPass(ORG, CONN, NOW));
    for (const sealed of runs.slice(0, 3)) {
      for (let ask = 0; ask < 20; ask += 1) expect((await answerModelAsk(form({ pass: sealed, shape: 'spelling' }), NOW)).status).toBe(503);
      // a run's own twenty, while its organisation still has asks left
      if (sealed === runs[0]) expect((await answerModelAsk(form({ pass: sealed, shape: 'spelling' }), NOW)).status).toBe(429);
    }
    expect(await answerModelAsk(form({ pass: runs[0] ?? '', shape: 'spelling' }), NOW)).toEqual({ status: 429, body: { refused: 'allowance' } });
    expect((await answerModelAsk(form({ pass: runs[3] ?? '', shape: 'spelling' }), NOW)).status).toBe(429);
    expect((await answerModelAsk(form({ pass: runs[0] ?? '' }), NOW)).status).toBe(503);
  });
});
