import { beforeEach, describe, expect, it, vi } from 'vitest';

import { THUMBNAIL_IDEA_CRAFT, THUMBNAIL_PICTURE_CRAFT } from '@/lib/editor/briefs/thumbnail-craft';
import type { EditorAsk, EditorError, EditorModel, EditorResult, PaintAsk, Painted } from '@/lib/editor/port';
import { _clearRateLimits } from '@/lib/guardrails/rate-limit';
import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase';

/**
 * A clip's thumbnail through the model's gateway (ADR-167): the idea, designed from the clip's sound and sealed for
 * its pass and its clip, then the scene, painted only from such a seal and a frame of the clip.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const CONN = '33333333-3333-4333-8333-333333333333';
const NOW = Date.UTC(2026, 11, 15, 14, 0, 0);

type Seat = EditorModel & { readonly asks: EditorAsk[]; readonly paints: PaintAsk[] };
const state: { db: FakeDatabase; model: Seat | null } = { db: fakeDatabase(), model: null };

const { told } = vi.hoisted(() => ({ told: [] as unknown[][] }));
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

const { answerModelAsk } = await import('./gateway');
const { FRAME_MAX_BYTES } = await import('./thumbnail');
const { sealPass, openPass } = await import('./pass');
type GatewayAnswer = Awaited<ReturnType<typeof answerModelAsk>>;
/** The JSON an answer carries: an idea, a refusal or a scene the room held. */
const bodyOf = (answer: GatewayAnswer): Readonly<Record<string, unknown>> => {
  if (!('body' in answer)) throw new Error('the gateway answered a picture');
  return answer.body;
};

const isError = (value: unknown): value is EditorError => typeof value === 'object' && value !== null && 'kind' in value && 'detail' in value;
/** A seat that answers its asks and paints from two scripts, in order, and keeps what it was handed. */
function seat(answers: unknown[], pictures: (Uint8Array | EditorError)[] = []): Seat {
  const asks: EditorAsk[] = [];
  const paints: PaintAsk[] = [];
  return {
    provider: 'gemini',
    hears: true,
    asks,
    paints,
    async ask(ask) {
      asks.push(ask);
      const next = answers.shift();
      if (next === undefined) throw new Error(`the script ran out at ask ${asks.length}`);
      return isError(next) ? { ok: false, error: next } : { ok: true, value: { json: next, model: `${ask.role}-model`, usage: { input: 10, output: 5 } } };
    },
    async paint(ask: PaintAsk): Promise<EditorResult<Painted>> {
      paints.push(ask);
      const next = pictures.shift();
      if (next === undefined) throw new Error('the painter was asked more often than the script allows');
      return isError(next) ? { ok: false, error: next } : { ok: true, value: { bytes: next, type: 'image/png', model: 'painter-model' } };
    },
  };
}

const OGG = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 2, ...new Array<number>(26).fill(0)]);
const FRAME = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const SCENE = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9]);
const HEARD = { language: 'ar-EG', said: 'هو هيرجع؟ الكروت بتقول إنه بيفكر فيكي وهياخد خطوة قريب', about: 'A reading about whether he will make a move.' };
const IDEA = {
  idea: 'The reader holds a sealed letter while a man waits in a lit doorway behind her.',
  scene: 'A dim hallway at night, a lit doorway at the top of a staircase.',
  prop: 'a wax-sealed envelope',
  palette: 'amber',
  band: 'top',
};
const draft = { heard: HEARD, ...IDEA, words: 'هياخد خطوة؟' };
const read = { faithful: true, oneIdea: true, glance: true, safe: true, why: 'ok' };
const alike = { same: true, distorted: false, words: false, why: 'ok' };

function ideaForm(fields: { pass?: string; n?: string; style?: string; craft?: string; sound?: Uint8Array } = {}): FormData {
  const data = new FormData();
  data.set('pass', fields.pass ?? sealPass(ORG, CONN, NOW));
  data.set('shape', 'idea');
  data.set('n', fields.n ?? '2');
  data.set('style', fields.style ?? 'story');
  data.set('craft', fields.craft ?? THUMBNAIL_IDEA_CRAFT);
  data.set('sound', new Blob([fields.sound ?? OGG], { type: 'audio/ogg' }), 'clip-2-sound.ogg');
  return data;
}

function sceneForm(seal: string, fields: { pass?: string; n?: string; frame?: Uint8Array } = {}): FormData {
  const data = new FormData();
  data.set('pass', fields.pass ?? sealPass(ORG, CONN, NOW));
  data.set('shape', 'scene');
  data.set('n', fields.n ?? '2');
  data.set('seal', seal);
  data.set('craft', THUMBNAIL_PICTURE_CRAFT);
  data.set('frame', new Blob([fields.frame ?? FRAME], { type: 'image/jpeg' }), 'clip-2-frame.jpg');
  return data;
}

/** The pass a sealed one opens to, as the gateway reads it. */
const passId = (sealed: string): string => openPass(sealed, NOW)?.id ?? '';

beforeEach(() => {
  _clearRateLimits();
  state.db = fakeDatabase();
  state.db.tables.engine_connections = [{ id: CONN, org_id: ORG, engine: 'n8n' }];
  state.model = seat([draft, read]);
});

describe('a clip\'s thumbnail idea through the model\'s gateway (ADR-167)', () => {
  it('designs one idea from the clip\'s sound with the workflow\'s craft, and answers it in clear and sealed for its pass and clip', async () => {
    const pass = sealPass(ORG, CONN, NOW);
    const answer = await answerModelAsk(ideaForm({ pass }), NOW);
    expect(answer.status).toBe(200);
    expect(bodyOf(answer)).toMatchObject({ n: 2, ok: true, ...IDEA, words: 'هياخد خطوة؟', language: 'ar', style: 'story', lettering: 'brush' });
    const sealed = JSON.parse(/^sealed\((.*)\)$/s.exec(String(bodyOf(answer).seal))?.[1] ?? '{}');
    expect(sealed).toMatchObject({ v: 1, pass: passId(pass), n: 2, style: 'story', concept: { words: 'هياخد خطوة؟', band: 'top' } });
    expect(state.model?.asks[0]?.parts).toEqual([{ kind: 'sound', bytes: OGG, type: 'audio/ogg' }]);
    expect(state.model?.asks[0]?.instructions).toContain(THUMBNAIL_IDEA_CRAFT);
  });

  it('answers an idea the room held as held, with why, and seals nothing', async () => {
    state.model = seat([{ ...draft, words: 'اضغط على الرابط واشترك' }, { ...IDEA, words: 'اضغط الرابط' }]);
    const answer = await answerModelAsk(ideaForm(), NOW);
    expect(answer.status).toBe(200);
    expect(bodyOf(answer)).toMatchObject({ n: 2, ok: false });
    expect(bodyOf(answer)).not.toHaveProperty('seal');
  });

  it('refuses a clip it cannot name, a sound that is no Ogg file, a look no workflow offers and a long craft, and asks the model nothing', async () => {
    const refusals: [Parameters<typeof ideaForm>[0], string][] = [
      [{ n: '0' }, 'n'],
      [{ n: '10' }, 'n'],
      [{ n: 'two' }, 'n'],
      [{ sound: new Uint8Array([1, 2, 3]) }, 'sound'],
      [{ style: 'toString' }, 'style'],
      [{ craft: 'x'.repeat(8001) }, 'craft'],
    ];
    for (const [fields, word] of refusals) expect(await answerModelAsk(ideaForm(fields), NOW)).toEqual({ status: 400, body: { refused: word } });
    expect(state.model?.asks).toEqual([]);
  });
});

describe('a clip\'s thumbnail scene through the model\'s gateway (ADR-167)', () => {
  async function ideaSeal(pass: string): Promise<string> {
    const answer = await answerModelAsk(ideaForm({ pass }), NOW);
    return String(bodyOf(answer).seal);
  }

  it('paints the sealed idea around the frame\'s people with the workflow\'s craft, and answers the scene itself', async () => {
    const pass = sealPass(ORG, CONN, NOW);
    const seal = await ideaSeal(pass);
    state.model = seat([alike], [SCENE]);
    const answer = await answerModelAsk(sceneForm(seal, { pass }), NOW);
    expect(answer).toEqual({ status: 200, picture: { bytes: SCENE, type: 'image/png' } });
    expect(state.model?.paints[0]?.parts).toEqual([{ kind: 'picture', bytes: FRAME, type: 'image/jpeg' }]);
    expect(state.model?.paints[0]?.instructions).toContain(THUMBNAIL_PICTURE_CRAFT);
    expect(state.model?.paints[0]?.instructions).toContain(IDEA.idea);
  });

  it('answers a scene the reader found unlike its frame twice as held, with why, and no picture', async () => {
    const pass = sealPass(ORG, CONN, NOW);
    const seal = await ideaSeal(pass);
    const unlike = { same: false, distorted: false, words: false, why: 'another man' };
    state.model = seat([unlike, unlike], [SCENE, SCENE]);
    const said = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const answer = await answerModelAsk(sceneForm(seal, { pass }), NOW);
    expect(answer).toMatchObject({ status: 422, body: { n: 2, ok: false, held: 'likeness' } });
    expect(answer).not.toHaveProperty('picture');
    expect(state.model?.paints).toHaveLength(2);
    // what a scene cost is read from the Worker's log by its paintings (W-187), never by a word of the clip
    expect(said.mock.calls.flat().join('\n')).toContain('clip 2: no thumbnail scene (held: likeness), 2 painted');
    said.mockRestore();
  });

  it('tells a seat that did not answer, for the idea and for the scene', async () => {
    const pass = sealPass(ORG, CONN, NOW);
    const seal = await ideaSeal(pass);
    told.length = 0;
    state.model = seat([], [{ kind: 'unavailable', detail: 'overloaded' }]);
    expect(await answerModelAsk(sceneForm(seal, { pass }), NOW)).toEqual({ status: 502, body: { refused: 'model' } });
    state.model = seat([{ kind: 'rejected', status: 400, code: 'INVALID_ARGUMENT', detail: 'bad request' }]);
    expect(await answerModelAsk(ideaForm({ pass }), NOW)).toEqual({ status: 502, body: { refused: 'model' } });
    expect(told).toEqual([
      ['writer.refused', expect.stringContaining('unavailable: overloaded'), 'warning', { kind: 'unavailable' }],
      ['writer.refused', expect.stringContaining('bad request'), 'error', { kind: 'rejected' }],
    ]);
  });

  it('paints only an idea the gateway sealed for this pass and this clip, and only from a JPEG frame', async () => {
    const pass = sealPass(ORG, CONN, NOW);
    const seal = await ideaSeal(pass);
    state.model = seat([], []);
    // the right pass and clip around an idea the room never made: it carries no language
    const malformed = `sealed(${JSON.stringify({ v: 1, pass: passId(pass), n: 2, style: 'story', concept: { ...IDEA, words: 'x' } })})`;
    const refusals: [FormData, string][] = [
      [sceneForm(seal, { pass: sealPass(ORG, CONN, NOW) }), 'seal'],
      [sceneForm(seal, { pass, n: '3' }), 'seal'],
      [sceneForm('v2.k.iv.tag.data', { pass }), 'seal'],
      [sceneForm(malformed, { pass }), 'seal'],
      [sceneForm(seal, { pass, frame: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) }), 'frame'],
      [sceneForm(seal, { pass, frame: new Uint8Array(FRAME_MAX_BYTES + 1).fill(0xff) }), 'frame'],
    ];
    for (const [form, word] of refusals) expect(await answerModelAsk(form, NOW)).toEqual({ status: 400, body: { refused: word } });
    expect(state.model?.paints).toEqual([]);
  });

  it('keeps a run\'s thumbnails to their own allowance, apart from its hooks', async () => {
    const pass = sealPass(ORG, CONN, NOW);
    state.model = null;
    for (let ask = 0; ask < 12; ask += 1) expect((await answerModelAsk(ideaForm({ pass }), NOW)).status).toBe(503);
    expect(await answerModelAsk(ideaForm({ pass }), NOW)).toEqual({ status: 429, body: { refused: 'allowance' } });
    const hook = new FormData();
    hook.set('pass', pass);
    hook.set('shape', 'hook');
    expect((await answerModelAsk(hook, NOW)).status).toBe(400);
  });
});
