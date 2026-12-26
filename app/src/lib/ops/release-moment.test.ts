import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { EngineResult } from '@/lib/engines/port';
import { IDEMPOTENT } from '@/lib/supabase/fetch';
import runWorkflow from '@/lib/templates/content-repost/n8n-workflow.json';
import { fakeClient, fakeDatabase, type FakeDatabase, type Row } from '@/test/fake-supabase';

/**
 * When a release may be begun on a server (ADR-227), at its seam: an in-memory Supabase plays the journal and a stub the
 * engine. What is promised: work that is known to be under way holds a release, for six hours at most, and it is then put
 * off, never run over the work; an engine that says nothing holds it for half an hour, unless the journal says that none
 * can be up; its operator's word alone runs over the work; and what cannot be read is no word at all, so nothing is begun
 * on it.
 */

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  troubles: [] as unknown[][],
  isIdle: null as unknown as ReturnType<typeof vi.fn>,
  refused: new Set<string>(),
  /** the database's own clock */
  nowMs: 0,
}));

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.troubles.push(args) }));
vi.mock('@/lib/crypto/encryption', () => ({ decryptSecret: (sealed: string) => sealed.replace(/^sealed\((.*)\)$/, '$1') }));
vi.mock('@/lib/net/safe-url', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/net/safe-url')>()),
  assertPublicHttpUrl: async (url: string) => (state.refused.has(url) ? { ok: false, reason: 'resolvesPrivate' } : { ok: true }),
}));
vi.mock('@/lib/engines', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/engines')>()),
  engineFor: () => ({ isIdle: state.isIdle }),
}));

const { momentOf, HELD_FOR_MS, SILENT_FOR_MS, SILENT_AFTER_STUCK_MS } = await import('./release-moment');
const { OWN_RUN_SILENT_MS } = await import('./work');

const NOW = Date.UTC(2026, 11, 25, 12, 0, 0);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const at = (ms: number): string => new Date(ms).toISOString();
const SERVER = '6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f13';
const ANOTHER_SERVER = '6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f14';
const ORG = '11111111-1111-4111-8111-111111111111';
const ANOTHER_ORG = '99999999-9999-4999-8999-999999999999';
const CONNECTION = 'c1111111-1111-4111-8111-111111111111';
const IDLE: EngineResult<boolean> = { ok: true, value: true };
const BUSY: EngineResult<boolean> = { ok: true, value: false };
const SILENT: EngineResult<boolean> = { ok: false, error: { kind: 'unreachable', detail: 'timeout' } };
const WAITING = { server: SERVER, release: 7 };

const releaseOf = (sequence: number, overrides: Row = {}): Row => ({
  server_id: SERVER,
  org_id: ORG,
  sequence,
  generation: 1,
  kept_at: at(NOW - 9 * HOUR),
  over_work: false,
  unheard_since: null,
  ended: 'healthy',
  ...overrides,
});

/** Release 7 of the server, kept an hour ago unless told, on the engine the server runs, after one that ended healthy. */
function kept(release: Row = {}): void {
  state.db.tables.ops_releases = [
    releaseOf(7, { kept_at: at(NOW - HOUR), ended: null, ...release }),
    releaseOf(6, { over_work: true }),
    releaseOf(7, { server_id: ANOTHER_SERVER, org_id: ANOTHER_ORG, over_work: true, ended: null }),
  ];
  state.db.tables.managed_servers = [{ id: SERVER, org_id: ORG, connection_id: CONNECTION, status: 'ready' }];
  state.db.tables.engine_connections = [
    {
      id: CONNECTION,
      org_id: ORG,
      engine: 'n8n',
      base_url: 'https://engine.example.com',
      api_key_ciphertext: 'sealed(key)',
      status: 'connected',
      last_tested_at: at(NOW - 5 * MINUTE),
    },
  ];
}

/** What the minute's own check last said of the engine, and how many minutes ago. */
function checked(status: 'connected' | 'error' | 'untested', minutesAgo: number): void {
  Object.assign(state.db.tables.engine_connections?.[0] ?? {}, { status, last_tested_at: at(NOW - minutesAgo * MINUTE) });
}

/** What becomes of release 7 when its host asks for it this many minutes from now. */
function askedAfter(minutes: number): ReturnType<typeof momentOf> {
  state.nowMs = NOW + minutes * MINUTE;
  return momentOf(WAITING, state.nowMs);
}
/** The same for each of several moments, one after the other. */
async function askedAtEach(minutes: readonly number[]): Promise<[minute: number, moment: string | null][]> {
  const answers: [number, string | null][] = [];
  for (const minute of minutes) answers.push([minute, await askedAfter(minute)]);
  return answers;
}

const start = (overrides: Row = {}): Row => ({
  id: 's-1',
  server_id: SERVER,
  org_id: ORG,
  generation: 1,
  kind: 'run',
  opened_at: at(NOW - 1000),
  expires_at: at(NOW + 1),
  unknown_at: null,
  ...overrides,
});

const endedOf = (sequence: number): unknown => state.db.tables.ops_releases?.find((row) => row.server_id === SERVER && row.sequence === sequence)?.ended;
const putOffs = () => state.db.calls.filter((call) => call.fn === 'ops_release_put_off');

beforeEach(() => {
  state.db = fakeDatabase();
  // as `0054` writes it: the first word on how a release ended stands
  state.db.functions.ops_release_put_off = ({ p_server, p_sequence }) => {
    const row = state.db.tables.ops_releases?.find((each) => each.server_id === p_server && each.sequence === p_sequence);
    if (!row) return { data: 'unknown', error: null };
    row.ended ??= 'customer_busy';
    return { data: row.ended === 'customer_busy' ? 'written' : 'settled', error: null };
  };
  // and since when its engine is silent: the first time stands until the engine says a word
  state.db.functions.ops_release_unheard = ({ p_server, p_sequence, p_unheard }) => {
    const row = state.db.tables.ops_releases?.find((each) => each.server_id === p_server && each.sequence === p_sequence && !each.ended);
    if (row) row.unheard_since = p_unheard ? (row.unheard_since ?? at(state.nowMs)) : null;
    return { data: null, error: null };
  };
  state.nowMs = NOW;
  state.troubles = [];
  state.refused.clear();
  state.isIdle = vi.fn(async () => IDLE);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('a release of a server nobody works on', () => {
  it('may be begun now, once its engine says that nothing is under way but a run it only keeps waiting', async () => {
    kept();
    expect(await momentOf(WAITING, NOW)).toBe('now');
    expect(state.isIdle).toHaveBeenCalledExactlyOnceWith({ baseUrl: 'https://engine.example.com', apiKey: 'key' }, { waitsAside: true });
  });

  it.each([
    ['is not connected any more', () => (state.db.tables.engine_connections = [])],
    ['was never connected', () => (state.db.tables.managed_servers = [{ id: SERVER, org_id: ORG, connection_id: null, status: 'ready' }])],
  ])('is not held for an engine that %s: there is nobody to ask', async (_what, arrange) => {
    kept();
    arrange();
    expect(await momentOf(WAITING, NOW)).toBe('now');
    expect(state.isIdle).not.toHaveBeenCalled();
    expect(state.troubles).toEqual([]);
  });

  it('is looked at within its own organization alone', async () => {
    kept();
    state.db.tables.ops_starts = [start({ org_id: ANOTHER_ORG }), start({ server_id: ANOTHER_SERVER })];
    expect(await momentOf(WAITING, NOW)).toBe('now');
    for (const query of state.db.queries.filter((each) => each.table !== 'ops_releases')) expect(query.filters, query.table).toContainEqual(['org_id', 'eq', ORG]);
  });
});

describe('a release that would stop its customer’s work', () => {
  it('waits while the engine says that a run is under way', async () => {
    kept();
    state.isIdle.mockResolvedValue(BUSY);
    expect(await momentOf(WAITING, NOW)).toBe('later');
    expect(putOffs()).toEqual([]);
  });

  it('waits for a start that may still arrive, which the engine cannot know of, and no longer than its lease lasts', async () => {
    kept();
    state.db.tables.ops_starts = [start()];
    expect(await momentOf(WAITING, NOW)).toBe('later');
    expect(state.isIdle).not.toHaveBeenCalled();
    expect(await momentOf(WAITING, NOW + 1)).toBe('now');
  });

  it('is put off, not run over a run that never ends, once it has waited six hours, and a person is told', async () => {
    kept({ kept_at: at(NOW) });
    state.isIdle.mockResolvedValue(BUSY);
    for (const hour of [0, 1, 2, 3, 4, 5]) expect(await momentOf(WAITING, NOW + hour * HOUR)).toBe('later');
    expect(await momentOf(WAITING, NOW + 6 * HOUR - 1)).toBe('later');
    expect(endedOf(7)).toBeNull();
    expect(state.troubles).toEqual([]);

    expect(await momentOf(WAITING, NOW + 6 * HOUR)).toBe('ended');
    expect(endedOf(7)).toBe('customer_busy');
    expect(putOffs()).toMatchObject([{ args: { p_server: SERVER, p_sequence: 7 } }]);
    expect(putOffs()[0]?.headers?.[IDEMPOTENT.header]).toBe(IDEMPOTENT.value);
    expect(state.troubles).toEqual([
      ['ops.agent', expect.stringContaining(`release 7 of ${SERVER} is put off`), 'error', { ask: 'newest', why: 'customer_busy' }, { everyTime: true }],
    ]);
  });

  it('is not put off for having waited long, but for work that is still there: a quiet server takes it at any hour', async () => {
    kept({ kept_at: at(NOW - 20 * HOUR) });
    expect(await momentOf(WAITING, NOW)).toBe('now');
    expect(putOffs()).toEqual([]);
  });

  it('runs over it when its operator said so as it was issued, and nobody is asked', async () => {
    kept({ over_work: true });
    state.isIdle.mockResolvedValue(BUSY);
    state.db.tables.ops_starts = [start()];
    expect(await momentOf(WAITING, NOW)).toBe('now');
    expect(state.db.queries.map((query) => query.table)).toEqual(['ops_releases']);
    expect(state.isIdle).not.toHaveBeenCalled();
  });

  it('is nobody’s to put off once another word stands, or its server moved on meanwhile', async () => {
    state.isIdle.mockResolvedValue(BUSY);
    for (const [word, moment] of [
      ['settled', 'ended'],
      ['unknown', 'later'],
    ]) {
      kept({ kept_at: at(NOW - HELD_FOR_MS) });
      state.db.functions.ops_release_put_off = () => ({ data: word, error: null });
      expect({ word, moment: await momentOf(WAITING, NOW) }).toEqual({ word, moment });
    }
    expect(state.troubles).toEqual([]);
  });
});

describe('a release whose server’s engine does not answer', () => {
  const answers = (answer: EngineResult<boolean>) => state.isIdle.mockResolvedValue(answer);
  /** Release 7, and an engine that the minute's own check does not reach either. */
  const keptUnheard = (release: Row = {}): void => {
    kept(release);
    checked('error', 1);
  };

  it.each([
    ['does not answer', () => answers(SILENT)],
    ['is answered for by its tunnel, which finds nobody', () => answers({ ok: false, error: { kind: 'rejected', status: 530, detail: 'error code: 1033' } })],
    ['cannot be asked: its key does not open', () => state.isIdle.mockRejectedValue(new Error('unable to authenticate data'))],
    ['has an address its key may not go to', () => state.refused.add('https://engine.example.com')],
  ])('is held until an engine that %s has been silent for half an hour, and may then be its cure', async (_what, arrange) => {
    keptUnheard();
    arrange();
    expect(await askedAtEach([0, 5, 10, 29])).toEqual([
      [0, 'later'],
      [5, 'later'],
      [10, 'later'],
      [29, 'later'],
    ]);
    expect(await askedAfter(SILENT_FOR_MS / MINUTE)).toBe('now');
    expect(state.troubles).toEqual([]);
  });

  it('is held over one answer that was missed, with the run it said was under way a minute before', async () => {
    keptUnheard();
    answers(BUSY);
    expect(await askedAtEach([0, 1, 2, 3])).toEqual([0, 1, 2, 3].map((minute) => [minute, 'later']));
    answers(SILENT);
    expect(await askedAfter(4)).toBe('later');
  });

  it.each([
    ['a run under way', () => answers(BUSY)],
    ['a start that was on its way to it', () => (state.db.tables.ops_starts = [start({ expires_at: at(NOW + 21 * MINUTE) })])],
  ])('waits its half hour from the start again once the engine was heard of: %s', async (_what, heard) => {
    keptUnheard();
    answers(SILENT);
    expect(await askedAfter(0)).toBe('later');
    heard();
    expect(await askedAfter(20)).toBe('later');
    answers(SILENT);
    expect(await askedAtEach([25, 40, 54])).toEqual([
      [25, 'later'],
      [40, 'later'],
      [54, 'later'],
    ]);
    expect(await askedAfter(55)).toBe('now');
  });

  it('asks nothing of the database for an engine that was never silent', async () => {
    keptUnheard();
    answers(BUSY);
    await askedAtEach([0, 5]);
    expect(state.db.calls).toEqual([]);
  });

  it('is never put off for a silence, however long ago it was issued: nobody knows of any work', async () => {
    keptUnheard({ kept_at: at(NOW - 20 * HOUR) });
    answers(SILENT);
    expect(await askedAtEach([0, 29])).toEqual([
      [0, 'later'],
      [29, 'later'],
    ]);
    expect(await askedAfter(30)).toBe('now');
    expect(putOffs()).toEqual([]);
  });

  it.each([
    ['takes the product’s key no longer', { kind: 'unauthorized' }],
    ['does not let that key ask', { kind: 'forbidden', detail: 'missing scope' }],
  ] as const)('is held as over its work while the engine answers that it %s: whoever says so is up', async (_what, error) => {
    keptUnheard({ kept_at: at(NOW - 5 * HOUR) });
    answers({ ok: false, error });
    expect(await askedAtEach([0, 15, 31, 59])).toEqual([0, 15, 31, 59].map((minute) => [minute, 'later']));
    // it was never silent, so no silence is kept
    expect(state.db.calls).toEqual([]);

    expect(await askedAfter(60)).toBe('ended');
    expect(endedOf(7)).toBe('customer_busy');
  });

  it('is held as over its work while the minute’s own check hears the engine, which is up and does not say what it does', async () => {
    kept({ kept_at: at(NOW - 5 * HOUR) });
    // as n8n does that is older than a word it is asked for
    answers({ ok: false, error: { kind: 'rejected', status: 400, detail: 'status must be one of the allowed values' } });
    for (const minute of [0, 15, 30, 45]) {
      checked('connected', -minute);
      expect({ minute, moment: await askedAfter(minute) }).toEqual({ minute, moment: 'later' });
    }
    expect(state.db.calls).toEqual([]);

    expect(await askedAfter(60)).toBe('ended');
    expect(endedOf(7)).toBe('customer_busy');
  });

  it('waits its half hour from when that check no longer hears it either, or has not looked for as long', async () => {
    for (const lost of [() => checked('error', -10), () => checked('connected', 20)]) {
      kept();
      answers(SILENT);
      checked('connected', 0);
      expect(await askedAfter(5)).toBe('later');
      lost();
      expect(await askedAtEach([10, 39])).toEqual([
        [10, 'later'],
        [39, 'later'],
      ]);
      expect(await askedAfter(40)).toBe('now');
    }
  });
});

describe('a silence that the journal says something of', () => {
  /** The releases before release 7, and an engine the minute's own check does not reach either. */
  function after(...before: Row[]): void {
    kept();
    state.db.tables.ops_releases = [...(state.db.tables.ops_releases ?? []).filter((row) => row.server_id !== SERVER || row.sequence === 7), ...before];
    checked('error', 5);
    state.isIdle.mockResolvedValue(SILENT);
  }
  const command = (generation: number, overrides: Row = {}): Row => ({ server_id: SERVER, org_id: ORG, generation, kind: 'reinstall', outcome: 'accepted', ...overrides });
  const commanded = (...commands: Row[]): void => {
    state.db.tables.ops_intents = commands;
  };

  it('holds nothing on a server made anew, whose connection still names the engine that was there', async () => {
    after(releaseOf(6));
    Object.assign(state.db.tables.ops_releases?.[0] ?? {}, { generation: 3 });
    expect(await askedAfter(0)).toBe('later');
    commanded(command(3));
    expect(await askedAfter(0)).toBe('now');
  });

  it('holds nothing before the first release its host began: there is no engine of ours yet', async () => {
    after();
    expect(await askedAfter(0)).toBe('now');
  });

  it('holds for five minutes, and no longer, after a release that left the host stuck: its engine may be down for good', async () => {
    after(releaseOf(5), releaseOf(6, { ended: 'stuck' }));
    expect(await askedAtEach([0, 1, 4])).toEqual([0, 1, 4].map((minute) => [minute, 'later']));
    expect(await askedAfter(SILENT_AFTER_STUCK_MS / MINUTE)).toBe('now');
  });

  it('is none while a stuck host’s engine, left at work as it was, only misses an answer now and then', async () => {
    after(releaseOf(6, { ended: 'stuck' }));
    for (const minute of [0, 4, 8, 12]) {
      state.isIdle.mockResolvedValue(SILENT);
      expect(await askedAtEach([minute, minute + 2])).toEqual([
        [minute, 'later'],
        [minute + 2, 'later'],
      ]);
      state.isIdle.mockResolvedValue(BUSY);
      expect(await askedAfter(minute + 3)).toBe('later');
    }
  });

  it.each([
    ['healthy', 'refused', 'later'],
    ['healthy', 'customer_busy', 'later'],
    ['rolled_back', 'refused', 'later'],
    ['stuck', 'refused', 'now'],
    ['stuck', 'customer_busy', 'now'],
  ])('is read from the last release that ran there: %s, then one %s that did not', async (ran, didNot, moment) => {
    after(releaseOf(4), releaseOf(5, { ended: ran }), releaseOf(6, { ended: didNot }));
    expect(await askedAfter(0)).toBe('later');
    expect(await askedAfter(SILENT_AFTER_STUCK_MS / MINUTE)).toBe(moment);
  });

  it('is read from the last time its disk was emptied, of several', async () => {
    after(releaseOf(6, { generation: 4 }));
    commanded(command(3), command(6));
    expect(await askedAfter(0)).toBe('now');
  });

  it.each([
    ['a reinstall nobody took yet', { outcome: 'reserved' }],
    ['a reinstall its provider refused', { outcome: 'refused' }],
    ['a reinstall nobody knows the end of', { outcome: 'unknown' }],
    ['a cancel its provider took', { kind: 'cancel' }],
  ])('is not one for %s, which emptied nothing anybody knows of', async (_what, overrides) => {
    after(releaseOf(6));
    commanded(command(3, overrides));
    expect(await askedAfter(0)).toBe('later');
  });

  it('is worth less than an answer: a stuck host whose engine says that a run is under way is left alone', async () => {
    after(releaseOf(6, { ended: 'stuck' }));
    state.isIdle.mockResolvedValue(BUSY);
    expect(await askedAfter(0)).toBe('later');
  });

  it('is worth less than the answer the minute’s own check had lately: an engine may run on after a release that is stuck', async () => {
    after(releaseOf(6, { ended: 'stuck' }));
    checked('connected', 10);
    expect(await askedAfter(0)).toBe('later');
    expect(await askedAfter(5)).toBe('later');
    checked('error', -6);
    expect(await askedAfter(6)).toBe('later');
    expect(await askedAfter(11)).toBe('now');
  });

  it('stands when that check has not run for half an hour, and so says nothing', async () => {
    after(releaseOf(6, { ended: 'stuck' }));
    checked('connected', 30);
    expect(await askedAfter(0)).toBe('later');
    expect(await askedAfter(5)).toBe('now');
  });
});

describe('a run of the product’s own', () => {
  const run = (overrides: Row = {}): Row => ({
    id: 'r-1',
    org_id: ORG,
    connection_id: CONNECTION,
    status: 'running',
    finished_at: null,
    request: { format: 'clips' },
    progress: null,
    synced_at: at(NOW - 10 * MINUTE),
    ...overrides,
  });

  it.each([
    ['says that nothing runs, since it only waits for the media service', IDLE],
    ['does not answer', SILENT],
  ])('holds a release while the engine %s', async (_what, answer) => {
    kept();
    state.isIdle.mockResolvedValue(answer);
    for (const open of [run(), run({ status: 'queued' }), run({ request: null, progress: { seq: 4 } })]) {
      state.db.tables.workflow_runs = [open];
      expect(await askedAfter(0)).toBe('later');
    }
  });

  it('holds it on a host the last release left stuck, too, and has it put off after six hours', async () => {
    kept({ kept_at: at(NOW - 5 * HOUR) });
    Object.assign(state.db.tables.ops_releases?.[1] ?? {}, { ended: 'stuck' });
    state.db.tables.engine_connections = [{ ...state.db.tables.engine_connections?.[0], status: 'error' }];
    state.isIdle.mockResolvedValue(SILENT);
    state.db.tables.workflow_runs = [run()];
    expect(await askedAfter(0)).toBe('later');
    expect(await askedAfter(60)).toBe('ended');
    expect(endedOf(7)).toBe('customer_busy');
  });

  it.each([
    ['has ended', run({ status: 'succeeded', finished_at: at(NOW - MINUTE) })],
    ['is the customer’s own, as a sync last saw it wait', run({ status: 'queued', request: null })],
    ['is on another engine of the organisation', run({ connection_id: 'c2222222-2222-4222-8222-222222222222' })],
    ['is another organisation’s', run({ org_id: ANOTHER_ORG })],
    ['said its last word longer ago than any stage of it takes', run({ synced_at: at(NOW - OWN_RUN_SILENT_MS) })],
  ])('holds nothing once it %s', async (_what, row) => {
    kept();
    state.db.tables.workflow_runs = [row];
    expect(await askedAfter(0)).toBe('now');
  });

  it('that nobody ends, as when its engine was lost, holds a release no longer than that, and has none put off', async () => {
    kept({ kept_at: at(NOW) });
    state.db.tables.workflow_runs = [run({ synced_at: at(NOW - MINUTE) })];
    expect(await askedAtEach([0, 358])).toEqual([
      [0, 'later'],
      [358, 'later'],
    ]);
    expect(await askedAfter(359)).toBe('now');
    expect(putOffs()).toEqual([]);
  });

  it('is given as long for a word as the longest stage of its workflow', () => {
    const HOURS_IN: Record<string, number> = { minutes: 1 / 60, hours: 1 };
    const limits = runWorkflow.nodes.flatMap(({ parameters }) => {
      const { limitWaitTime, resumeAmount, resumeUnit } = parameters as { limitWaitTime?: boolean; resumeAmount?: number; resumeUnit?: string };
      return limitWaitTime ? [(resumeAmount ?? NaN) * (HOURS_IN[resumeUnit ?? ''] ?? NaN) * HOUR] : [];
    });
    expect(limits.length).toBeGreaterThan(5);
    expect(Math.max(...limits)).toBe(OWN_RUN_SILENT_MS);
  });
});

describe('a moment that cannot be told', () => {
  it.each(['ops_releases', 'ops_starts', 'managed_servers', 'workflow_runs', 'engine_connections'])('is no moment to begin in when %s cannot be read', async (table) => {
    kept();
    state.db.failures[table] = { code: '08006', message: 'connection reset' };
    expect(await momentOf(WAITING, NOW)).toBeNull();
    // the database's own refusal was told at its own door
    expect(state.troubles).toEqual([]);
  });

  it('is none for a release the journal does not hold, or one put off in a word it does not know, and a person is told', async () => {
    kept();
    expect(await momentOf({ server: SERVER, release: 8 }, NOW)).toBeNull();
    kept({ kept_at: at(NOW - HELD_FOR_MS) });
    state.isIdle.mockResolvedValue(BUSY);
    state.db.functions.ops_release_put_off = () => ({ data: 'perhaps', error: null });
    expect(await momentOf(WAITING, NOW)).toBeNull();
    expect(state.troubles.map(([site, , level, tags]) => ({ site, level, tags }))).toEqual([
      { site: 'ops.agent', level: 'error', tags: { ask: 'newest', why: 'unread' } },
      { site: 'ops.agent', level: 'error', tags: { ask: 'newest', why: 'unread' } },
    ]);
  });

  it.each(['ops_intents', 'ops_release_unheard'])('is none when an engine is silent and %s does not answer', async (what) => {
    kept();
    checked('error', 1);
    state.isIdle.mockResolvedValue(SILENT);
    const error = { code: '08006', message: 'connection reset' };
    state.db.failures[what] = error;
    state.db.functions.ops_release_unheard = () => ({ data: null, error: what === 'ops_release_unheard' ? error : null });
    expect(await momentOf(WAITING, NOW)).toBeNull();
    expect(state.troubles).toEqual([]);
  });

  it('is none when the word that puts it off could not be written', async () => {
    kept({ kept_at: at(NOW - HELD_FOR_MS) });
    state.isIdle.mockResolvedValue(BUSY);
    state.db.functions.ops_release_put_off = () => ({ data: null, error: { code: '57014', message: 'canceling statement due to statement timeout' } });
    expect(await momentOf(WAITING, NOW)).toBeNull();
  });
});
