import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { _clearRateLimits } from '@/lib/guardrails/rate-limit';
import { fakeClient, fakeDatabase, type FakeDatabase } from '@/test/fake-supabase';
import { byteAt, patternedClip } from '@/test/patterned-clip';

/**
 * A clip fetched by the platform it was handed to (ADR-172), at its boundary: an in-memory Supabase records every
 * query, the engine's run door and clip door are stubbed. What is pinned: the ticket in the query is the whole of the
 * right to a clip, and it opens one clip of one publication of one organisation while the publication has not ended;
 * the answer leaves with the clip's length before the engine is asked; the clip is relayed as it is read; and every
 * other ask is a 404 that says nothing.
 */

const KEY = Buffer.alloc(32, 7);
const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '99999999-9999-4999-8999-999999999999';
const RUN = '77777777-7777-4777-8777-777777777777';
const PUBLICATION = '42f72757-5cb3-4978-b88b-1c857a97dc8f';
const BYTES = 3 * 1024;
const NOW = Date.UTC(2026, 11, 18, 3, 0, 0);
const DOOR = { baseUrl: 'https://n8n.shop.example.com', runKey: 'run-key' };
const META_AGENT = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';

const state = vi.hoisted(() => ({
  db: null as unknown as FakeDatabase,
  openRunDoor: vi.fn(),
  askForClip: vi.fn(),
}));

vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => fakeClient(state.db, 'admin') }));
vi.mock('@/lib/env', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/env')>()), getEncryptionKey: () => KEY }));
vi.mock('./run-door', () => ({ openRunDoor: state.openRunDoor }));
vi.mock('@/lib/templates/content-repost/engine', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/templates/content-repost/engine')>()),
  askForClip: state.askForClip,
}));

const { answerClipFetch } = await import('./clip-fetch');
const { mintClipTicket } = await import('./clip-ticket');

const ticketFor = (subject: { orgId?: string; publicationId?: string; bytes?: number } = {}, at = NOW) =>
  mintClipTicket(new Uint8Array(KEY), { orgId: ORG, publicationId: PUBLICATION, bytes: BYTES, ...subject }, at);

/** A fetch as Meta's fetcher sends one, at `NOW`, for the whole clip or the part `range` names. */
const fetchOf = async (file: string, ticket: string | null, method: 'GET' | 'HEAD' = 'GET', range: string | null = null) =>
  answerClipFetch(method, file, ticket, { userAgent: META_AGENT, range }, NOW);

beforeEach(() => {
  _clearRateLimits();
  state.db = fakeDatabase();
  state.db.tables.publications = [{ id: PUBLICATION, org_id: ORG, run_id: RUN, clip_number: 1, status: 'uploading' }];
  state.openRunDoor.mockReset().mockResolvedValue({ door: DOOR, engineRunId: '1126' });
  state.askForClip.mockReset().mockImplementation(async () => ({ ok: true, value: { body: patternedClip(BYTES).body, length: null } }));
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('a clip fetched from its address', () => {
  it('is handed over at the length its ticket names, read from the run’s engine for that publication’s clip', async () => {
    const res = await fetchOf('clip-1.mp4', await ticketFor());
    expect(res.status).toBe(200);
    expect([res.headers.get('content-type'), res.headers.get('content-length'), res.headers.get('accept-ranges'), res.headers.get('cache-control')]).toEqual([
      'video/mp4',
      String(BYTES),
      'bytes',
      'private, no-store',
    ]);
    const body = new Uint8Array(await res.arrayBuffer());
    expect([body.byteLength, body[0], body[BYTES - 1]]).toEqual([BYTES, byteAt(0), byteAt(BYTES - 1)]);
    expect(state.openRunDoor).toHaveBeenCalledWith(ORG, RUN);
    expect(state.askForClip).toHaveBeenCalledWith(DOOR, '1126', 'clip-1.mp4');
    // the publication was read in the ticket's organisation alone
    const read = state.db.queries.find((query) => query.table === 'publications');
    expect(read?.filters).toEqual(expect.arrayContaining([['org_id', 'eq', ORG], ['id', 'eq', PUBLICATION]]));
  });

  it('answers without waiting for the engine, which takes seconds to start: a fetcher waits on headers less than on bytes', async () => {
    let handOver: (value: unknown) => void = () => undefined;
    state.askForClip.mockImplementation(() => new Promise((resolve) => (handOver = resolve)));
    const res = await fetchOf('clip-1.mp4', await ticketFor());
    expect([res.status, res.headers.get('content-length')]).toEqual([200, String(BYTES)]);
    const reading = res.arrayBuffer();
    await vi.waitFor(() => expect(state.askForClip).toHaveBeenCalledTimes(1));
    handOver({ ok: true, value: { body: patternedClip(BYTES).body, length: null } });
    expect((await reading).byteLength).toBe(BYTES);
  });

  it('answers a HEAD with the same headers and no body, without asking the engine', async () => {
    const res = await fetchOf('clip-1.mp4', await ticketFor(), 'HEAD');
    expect([res.status, res.headers.get('content-length'), res.headers.get('accept-ranges'), res.body]).toEqual([200, String(BYTES), 'bytes', null]);
    expect(state.askForClip).not.toHaveBeenCalled();
  });

  /**
   * Meta's fetcher asks `Range: bytes=0-0` first, to learn the clip's size from a 206 (read in the Worker's log on
   * 2026-12-18): answered with the whole clip, each ask cost 144 MB and about 45 s, and Meta refused the upload.
   */
  it('answers the part a Range asks for with 206 and where it lies, and lets the engine go once the part has left', async () => {
    // a clip of three pieces of 1 MiB, so the engine still has more to give when the probe's one byte has left
    const big = 3 * 1024 * 1024;
    let released = false;
    state.askForClip.mockImplementationOnce(async () => ({ ok: true, value: { body: patternedClip(big, { cancel: () => (released = true) }).body, length: null } }));
    const probe = await fetchOf('clip-1.mp4', await ticketFor({ bytes: big }), 'GET', 'bytes=0-0');
    expect([probe.status, probe.headers.get('content-range'), probe.headers.get('content-length')]).toEqual([206, `bytes 0-0/${big}`, '1']);
    expect([...new Uint8Array(await probe.arrayBuffer())]).toEqual([byteAt(0)]);
    expect(released).toBe(true);

    const middle = await fetchOf('clip-1.mp4', await ticketFor(), 'GET', 'bytes=1000-1999');
    expect([middle.status, middle.headers.get('content-range')]).toEqual([206, `bytes 1000-1999/${BYTES}`]);
    const relayed = new Uint8Array(await middle.arrayBuffer());
    expect([relayed.byteLength, relayed[0], relayed[999]]).toEqual([1000, byteAt(1000), byteAt(1999)]);

    const tail = await fetchOf('clip-1.mp4', await ticketFor(), 'GET', `bytes=${BYTES - 10}-`);
    expect([tail.status, tail.headers.get('content-range'), (await tail.arrayBuffer()).byteLength]).toEqual([206, `bytes ${BYTES - 10}-${BYTES - 1}/${BYTES}`, 10]);
  });

  it('answers 416 with the clip’s size for a part past its end', async () => {
    const res = await fetchOf('clip-1.mp4', await ticketFor(), 'GET', `bytes=${BYTES}-`);
    expect([res.status, res.headers.get('content-range')]).toEqual([416, `bytes */${BYTES}`]);
    expect(state.askForClip).not.toHaveBeenCalled();
  });

  it('may be fetched while its publication waits, goes up, is processed or tested, and not once it has ended', async () => {
    for (const status of ['scheduled', 'uploading', 'processing', 'testing']) {
      state.db.tables.publications = [{ id: PUBLICATION, org_id: ORG, run_id: RUN, clip_number: 1, status }];
      expect((await fetchOf('clip-1.mp4', await ticketFor(), 'HEAD')).status, status).toBe(200);
    }
    for (const status of ['published', 'draft', 'failed', 'cancelled']) {
      state.db.tables.publications = [{ id: PUBLICATION, org_id: ORG, run_id: RUN, clip_number: 1, status }];
      expect((await fetchOf('clip-1.mp4', await ticketFor(), 'HEAD')).status, status).toBe(404);
    }
  });

  it('is a 404 that says nothing for anything else its ticket does not open, and the engine is never asked', async () => {
    const valid = await ticketFor();
    const [version, claims] = valid.split('.');
    const asks: [string, string | null][] = [
      ['clip-1.mp4', null],
      ['clip-1.mp4', ''],
      ['clip-1.mp4', `${version}.${claims}.forged`],
      ['clip-1.mp4', await mintClipTicket(new Uint8Array(32).fill(9), { orgId: ORG, publicationId: PUBLICATION, bytes: BYTES }, NOW)],
      ['clip-1.mp4', await ticketFor({}, NOW - 31 * 60 * 1000)],
      ['clip-1.mp4', await ticketFor({ orgId: OTHER_ORG })],
      ['clip-1.mp4', await ticketFor({ publicationId: '33333333-3333-4333-8333-333333333333' })],
      ['clip-2.mp4', valid],
      ['clip-1-preview.mp4', valid],
    ];
    for (const [file, ticket] of asks) {
      const res = await fetchOf(file, ticket);
      expect([res.status, await res.text()], `${file} ${ticket?.slice(0, 24)}`).toEqual([404, '']);
    }
    expect(state.askForClip).not.toHaveBeenCalled();
  });

  it('is fetched no more than ten times in ten minutes for one publication', async () => {
    const ticket = await ticketFor();
    for (let fetch = 0; fetch < 10; fetch += 1) expect((await fetchOf('clip-1.mp4', ticket, 'HEAD')).status).toBe(200);
    expect((await fetchOf('clip-1.mp4', ticket, 'HEAD')).status).toBe(429);
  });

  it('answers 503 when its publication cannot be read, so the fetcher may come back', async () => {
    state.db.failures.publications = { code: 'XX000', message: 'connection reset' };
    expect((await fetchOf('clip-1.mp4', await ticketFor())).status).toBe(503);
  });

  it('breaks its body when the engine does not hand the clip over, and says why in the log', async () => {
    state.askForClip.mockResolvedValue({ ok: false, error: { kind: 'rejected', status: 404, detail: 'no such file' } });
    const res = await fetchOf('clip-1.mp4', await ticketFor());
    expect(res.status).toBe(200);
    await expect(res.arrayBuffer()).rejects.toThrow();
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining(`clip 1 of publication ${PUBLICATION} could not be read from the engine for a fetch: rejected 404: no such file`));
  });
});
