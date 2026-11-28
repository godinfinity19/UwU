import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { EditorAsk, EditorError } from '@/lib/editor/port';
import { _clearRateLimits } from '@/lib/guardrails/rate-limit';
import type { MemberRole } from '@/lib/org/types';
import { fakeClient, fakeDatabase, queriesBy, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * The editor's actions at their boundary: an in-memory Supabase plays the database and records every query, the
 * engine's doors and Google are stubbed, and the room itself (`write-words.ts`) is the real one. Each assertion is a
 * promise the actions make: the role is checked before anything happens, a key Google refuses is never stored, a key
 * is stored sealed and scoped to the caller's organisation and never handed back, another organisation's key is never
 * used, and a clip is fetched only for an organisation that has a writer.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '99999999-9999-4999-8999-999999999999';
const CONN = '22222222-2222-4222-8222-222222222222';
const INSTALL = '66666666-6666-4666-8666-666666666666';
const RUN = '77777777-7777-4777-8777-777777777777';
const FOREIGN_RUN = '77777777-7777-4777-8777-000000000009';
// made up, and built from pieces: the secret gate reads a longer, random-looking literal as a real key
const TYPED = ['AIza', 'made', 'up', 'for', 'the', 'test', 'only', '0000'].join('-');
const SECRET_NAME = 'editor_gemini_key';
// what the run knows of the long video its clips were cut from: public facts, and still not the writer's to be sent
const LONG_TITLE = 'حلقة طويلة عن الصبر';
const CHANNEL = 'قناة سارة';

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  role: 'owner' as MemberRole,
  check: vi.fn(),
  usedKeys: [] as string[],
  asks: [] as EditorAsk[],
  answers: [] as unknown[],
  engine: { askAboutRun: vi.fn(), askForClip: vi.fn() },
}));

vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => fakeClient(state.db, 'user') }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/org/active', () => ({ getActiveOrg: async () => ({ orgId: ORG, role: state.role }) }));
vi.mock('@/lib/net/safe-url', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/net/safe-url')>()),
  assertPublicHttpUrl: async () => ({ ok: true }),
}));
vi.mock('@/lib/crypto/encryption', () => ({
  encryptSecret: (plain: string) => `sealed(${plain})`,
  decryptSecret: (sealed: string) => sealed.replace(/^sealed\((.*)\)$/, '$1'),
}));
vi.mock('@/lib/templates/content-repost/engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/templates/content-repost/engine')>()),
  askAboutRun: state.engine.askAboutRun,
  askForClip: state.engine.askForClip,
}));
vi.mock('@/lib/editor/gemini/model', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/editor/gemini/model')>()),
  checkGeminiKey: state.check,
  geminiEditor: (key: string) => {
    state.usedKeys.push(key);
    return {
      provider: 'gemini' as const,
      hears: true,
      ask: async (ask: EditorAsk) => {
        state.asks.push(ask);
        const next = state.answers.shift();
        const failed = typeof next === 'object' && next !== null && 'kind' in next && 'detail' in next;
        return failed ? { ok: false as const, error: next as EditorError } : { ok: true as const, value: { json: next, model: `${ask.role}-model`, usage: { input: 1, output: 1 } } };
      },
    };
  },
}));

const { readEditor, removeKey, saveKey, writeHook, writeWords } = await import('./editor-actions');

const secret = (orgId: string, value: string): Row => ({ org_id: orgId, key: SECRET_NAME, value_ciphertext: `sealed(${value})`, meta: { savedAt: '2026-11-25T10:00:00.000Z' }, updated_at: '2026-11-25T10:00:00.000Z' });
const stages = { seq: 3, stages: [{ id: 'fetch-info', expected: 10, state: 'done', elapsed: 4 }, { id: 'store', expected: 3, state: 'done', elapsed: 1 }] };

function seed(secrets: Row[] = []): void {
  state.db = fakeDatabase();
  state.db.tables = {
    org_secrets: secrets,
    engine_connections: [{ id: CONN, org_id: ORG, engine: 'n8n', base_url: 'https://n8n.shop.example.com', api_key_ciphertext: 'sealed(k)', webhook_secret_ciphertext: 'sealed(w)', status: 'connected' }],
    workflow_installs: [{ id: INSTALL, org_id: ORG, connection_id: CONN, template_id: 'content-repost', status: 'active' }],
    workflow_runs: [
      { id: RUN, org_id: ORG, connection_id: CONN, install_id: INSTALL, engine_run_id: '42', status: 'succeeded', progress: stages, request: { v: 1, source: 'youtube', videoId: 'dQw4w9WgXcQ', title: LONG_TITLE, channel: CHANNEL, quality: 'max', count: 3, destinations: [] } },
      { id: FOREIGN_RUN, org_id: OTHER_ORG, connection_id: CONN, install_id: INSTALL, engine_run_id: '43', status: 'succeeded', progress: stages, request: null },
    ],
  };
}

const clipStream = (): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array([1, 2, 3, 4]));
      controller.close();
    },
  });

const SAID = 'اللي خانك مايستاهلش دمعة';
const draft = { heard: { language: 'ar-EG', said: SAID, about: 'تعافٍ' }, platforms: { tiktok: { text: 'قوم واقف تاني', tags: ['تعافي'] } } };
const passed = { sensitive: [], platforms: { tiktok: { faithful: true, safe: true, why: 'ok' } } };

beforeEach(() => {
  _clearRateLimits();
  seed();
  state.role = 'owner';
  state.check.mockReset().mockResolvedValue(null);
  state.usedKeys.length = 0;
  state.asks.length = 0;
  state.answers.length = 0;
  state.engine.askAboutRun.mockReset().mockResolvedValue({ ok: true, value: { status: 'succeeded', finishedAt: null, error: null, progress: null, clips: [{ n: 1, seconds: 64, bytes: 9, checks: [], preview: false }, { n: 2, seconds: 61, bytes: 9, checks: [], preview: true }], dropped: [] } });
  state.engine.askForClip.mockReset().mockImplementation(async () => ({ ok: true, value: { body: clipStream(), length: null } }));
});

/** The message a refusal names, or null for an answer that is not one. */
const keyOf = (result: object): string | null => ('ok' in result && result.ok === false && 'key' in result ? String(result.key) : null);

describe('saving the writer\'s key', () => {
  it('asks the role first: a member changes nothing and Google is not asked', async () => {
    state.role = 'member';
    const result = await saveKey(TYPED);
    expect(keyOf(result)).toBe('err.forbidden');
    expect(state.check).not.toHaveBeenCalled();
    expect(queriesBy(state.db, 'admin').filter((query) => query.table === 'org_secrets')).toEqual([]);
  });

  it('refuses what is not shaped like a key before Google is asked', async () => {
    for (const typed of ['short', `${TYPED} with spaces`, 42, null]) {
      expect(keyOf(await saveKey(typed))).toBe('editor.err.keyShape');
    }
    expect(state.check).not.toHaveBeenCalled();
    expect(state.db.tables.org_secrets).toEqual([]);
  });

  it('stores nothing when Google refuses the key', async () => {
    state.check.mockResolvedValue({ kind: 'unauthorized', detail: 'API key not valid' });
    expect(keyOf(await saveKey(TYPED))).toBe('editor.err.key');
    expect(state.db.tables.org_secrets).toEqual([]);
  });

  it('stops asking Google once a person has tried too many keys in a minute', async () => {
    state.check.mockResolvedValue({ kind: 'unauthorized', detail: 'API key not valid' });
    const answers: (string | null)[] = [];
    for (let attempt = 0; attempt < 31; attempt += 1) answers.push(keyOf(await saveKey(TYPED)));
    expect(answers.slice(0, 30).every((key) => key === 'editor.err.key')).toBe(true);
    expect(answers[30]).toBe('eng.err.tooMany');
    expect(state.check).toHaveBeenCalledTimes(30);
  });

  it('keeps the key it has when a new one is refused', async () => {
    seed([secret(ORG, 'the-first-key')]);
    state.check.mockResolvedValue({ kind: 'limit', detail: 'quota' });
    expect(keyOf(await saveKey(TYPED))).toBe('editor.err.limit');
    expect(state.db.tables.org_secrets?.[0]?.value_ciphertext).toBe('sealed(the-first-key)');
  });

  it('stores an accepted key sealed, for the caller\'s organisation, and never hands it back', async () => {
    const result = await saveKey(`  ${TYPED}  `);
    expect(result).toMatchObject({ ok: true, value: { connected: true } });
    expect(JSON.stringify(result)).not.toContain(TYPED);
    expect(state.check).toHaveBeenCalledWith(TYPED);
    const [row] = state.db.tables.org_secrets ?? [];
    expect(row).toMatchObject({ org_id: ORG, key: SECRET_NAME, value_ciphertext: `sealed(${TYPED})` });
    expect((row?.meta as Row).savedBy).toBe('u-1');
    expect(JSON.stringify(row?.meta)).not.toContain(TYPED);
  });

  it('never tells a page anything of the key it holds', async () => {
    seed([secret(ORG, TYPED)]);
    const view = await readEditor();
    expect(view).toEqual({ ok: true, value: { connected: true, savedAt: '2026-11-25T10:00:00.000Z' } });
  });

  it('says no writer is there when only another organisation has one', async () => {
    seed([secret(OTHER_ORG, TYPED)]);
    expect(await readEditor()).toEqual({ ok: true, value: { connected: false, savedAt: null } });
  });

  it('removes the caller\'s key and nobody else\'s', async () => {
    seed([secret(ORG, 'mine'), secret(OTHER_ORG, 'theirs')]);
    state.role = 'viewer';
    expect(keyOf(await removeKey())).toBe('err.forbidden');
    expect(state.db.tables.org_secrets).toHaveLength(2);
    state.role = 'admin';
    expect(await removeKey()).toEqual({ ok: true, value: { connected: false, savedAt: null } });
    expect(state.db.tables.org_secrets).toEqual([secret(OTHER_ORG, 'theirs')]);
  });
});

describe('asking the writer for a clip\'s words', () => {
  it('asks the role first: a viewer gets nothing and nothing is fetched', async () => {
    seed([secret(ORG, TYPED)]);
    state.role = 'viewer';
    expect(keyOf(await writeWords(RUN, 2, ['tiktok']))).toBe('err.forbidden');
    expect(state.engine.askForClip).not.toHaveBeenCalled();
  });

  it('fetches no clip for an organisation with no writer, even when another has one', async () => {
    seed([secret(OTHER_ORG, TYPED)]);
    expect(keyOf(await writeWords(RUN, 2, ['tiktok']))).toBe('editor.err.noKey');
    expect(state.engine.askAboutRun).not.toHaveBeenCalled();
    expect(state.engine.askForClip).not.toHaveBeenCalled();
    expect(state.usedKeys).toEqual([]);
  });

  it('writes for nothing that is not a platform, and for no clip that is not a number of one', async () => {
    seed([secret(ORG, TYPED)]);
    expect(keyOf(await writeWords(RUN, 2, ['myspace']))).toBe('editor.err.noPlatform');
    expect(keyOf(await writeWords(RUN, 2, 'tiktok'))).toBe('editor.err.noPlatform');
    expect(keyOf(await writeWords(RUN, 0, ['tiktok']))).toBe('clips.err.notFound');
    expect(keyOf(await writeWords(RUN, '2', ['tiktok']))).toBe('clips.err.notFound');
    expect(state.engine.askForClip).not.toHaveBeenCalled();
  });

  it('finds no run of another organisation', async () => {
    seed([secret(ORG, TYPED)]);
    expect(keyOf(await writeWords(FOREIGN_RUN, 2, ['tiktok']))).toBe('clips.err.notFound');
    expect(state.engine.askForClip).not.toHaveBeenCalled();
  });

  it('says so when the clip kept no small copy, and never fetches the clip itself', async () => {
    seed([secret(ORG, TYPED)]);
    expect(keyOf(await writeWords(RUN, 1, ['tiktok']))).toBe('editor.err.noSmallCopy');
    expect(state.engine.askForClip).not.toHaveBeenCalled();
  });

  it('lets the writer hear the clip\'s small copy with the organisation\'s own key, and hands the words back', async () => {
    seed([secret(ORG, TYPED), secret(OTHER_ORG, 'theirs')]);
    state.role = 'member';
    state.answers.push(draft, passed);
    const result = await writeWords(RUN, 2, ['tiktok', 'tiktok']);
    expect(result).toMatchObject({ ok: true, value: { words: { tiktok: { text: 'قوم واقف تاني', tags: ['تعافي'] } }, held: {}, sensitive: [], language: 'ar-EG' } });
    expect(state.usedKeys).toEqual([TYPED]);
    expect(state.engine.askForClip.mock.calls[0]?.slice(1)).toEqual(['42', 'clip-2-preview.mp4']);
    const heard = state.asks[0]?.parts.find((part) => part.kind === 'clip');
    expect(heard && heard.kind === 'clip' ? [...heard.bytes] : null).toEqual([1, 2, 3, 4]);
    expect(JSON.stringify(result)).not.toContain(TYPED);
  });

  it('sends the writer the clip and nothing else the organisation holds: neither the long video\'s title nor its channel', async () => {
    seed([secret(ORG, TYPED)]);
    state.answers.push(draft, passed);
    expect(await writeWords(RUN, 2, ['tiktok'])).toMatchObject({ ok: true });
    // the writer is handed the clip alone; the second reader, what the writer itself heard and wrote
    expect(state.asks[0]?.parts.map((part) => part.kind)).toEqual(['clip']);
    const sent = JSON.stringify(state.asks.map((ask) => [ask.instructions, ask.parts.filter((part) => part.kind === 'text')]));
    expect(sent).not.toContain(LONG_TITLE);
    expect(sent).not.toContain(CHANNEL);
  });

  it('says in the person\'s words why Google did not answer', async () => {
    seed([secret(ORG, TYPED)]);
    state.answers.push({ kind: 'unauthorized', detail: 'API key not valid' });
    expect(keyOf(await writeWords(RUN, 2, ['tiktok']))).toBe('editor.err.key');
    state.answers.push({ kind: 'billing', detail: 'no credit' });
    expect(keyOf(await writeWords(RUN, 2, ['tiktok']))).toBe('editor.err.billing');
  });
});

describe('asking the writer for a story\'s hook line', () => {
  const STORY_SAID = 'أنا سبت الشغل في يوم واحد، ومحدش صدق اللي حصل بعدها.';
  const storiesRun = (style: 'passage' | 'highlights' = 'passage'): Row => ({
    id: RUN, org_id: ORG, connection_id: CONN, install_id: INSTALL, engine_run_id: '42', status: 'succeeded', progress: stages,
    request: { v: 1, source: 'youtube', videoId: 'dQw4w9WgXcQ', title: LONG_TITLE, channel: CHANNEL, quality: 'max', count: 2, destinations: [], format: 'stories', style },
  });

  beforeEach(() => {
    seed([secret(ORG, TYPED)]);
    state.db.tables.workflow_runs = [storiesRun()];
  });

  it('hears the story as the run made it, told its place, and hands the line back', async () => {
    state.answers.push({ heard: { language: 'ar-EG', said: STORY_SAID, about: 'ساب شغله' }, hook: 'ساب شغله في يوم واحد' }, { faithful: true, safe: true, why: 'ok' });
    const result = await writeHook(RUN, 2);
    expect(result).toEqual({ ok: true, value: { n: 2, hook: 'ساب شغله في يوم واحد', language: 'ar', held: null, writer: true } });
    expect(state.engine.askForClip.mock.calls[0]?.slice(1)).toEqual(['42', 'clip-2-preview.mp4']);
    expect(state.asks[0]?.parts.map((part) => part.kind)).toEqual(['clip']);
    expect(state.asks[0]?.instructions).toContain('the last part, part 2 of 2');
    const sent = JSON.stringify(state.asks.map((ask) => [ask.instructions, ask.parts.filter((part) => part.kind === 'text')]));
    expect(sent).not.toContain(LONG_TITLE);
    expect(sent).not.toContain(CHANNEL);
  });

  it('gives the plain line to an organisation with no writer, fetching nothing: the writer is never a condition', async () => {
    seed([secret(OTHER_ORG, TYPED)]);
    state.db.tables.workflow_runs = [storiesRun()];
    expect(await writeHook(RUN, 2)).toEqual({ ok: true, value: { n: 2, hook: null, language: 'ar', held: null, writer: false } });
    expect(state.engine.askForClip).not.toHaveBeenCalled();
    expect(state.usedKeys).toEqual([]);
  });

  it('answers a writer that cannot answer with its reason, so the page can wait and ask again', async () => {
    state.answers.push({ kind: 'unavailable', detail: 'overloaded' });
    expect(keyOf(await writeHook(RUN, 2))).toBe('editor.err.unavailable');
  });

  it('writes no line for a run that is not stories, a story it did not make, or a viewer', async () => {
    state.db.tables.workflow_runs = [{ ...storiesRun(), request: { ...storiesRun().request as Row, format: 'clips' } }];
    expect(keyOf(await writeHook(RUN, 2))).toBe('hooks.err.notStories');
    state.db.tables.workflow_runs = [storiesRun()];
    expect(keyOf(await writeHook(RUN, 7))).toBe('clips.err.notFound');
    state.role = 'viewer';
    expect(keyOf(await writeHook(RUN, 2))).toBe('err.forbidden');
    expect(state.engine.askForClip).not.toHaveBeenCalled();
  });
});
