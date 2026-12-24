import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { RunPass } from '@/lib/products/access';
import { meetingOf, memoryJournal, testDestination, type TestDestination } from '@/test/report-doubles';
import { ORG_A, ORG_B, REPORT_DOCUMENT, sealed } from '@/test/releases';

import type { ReportJournal } from './ports';
import { runDailyReport, SENDING_LEASE_MS, type ReportRequest } from './run';

/**
 * One day's report reaches its destination once (`NewVisionRust/MASTER-PLAN.md` §9, second journey, and §10 "Three
 * independent guards": reserve a stable intent before the effect, and after an ambiguous answer ask or hold). A repeat
 * finds the first run's receipt, and a delivery nobody knows about is asked after, never sent again on a guess.
 */

const NOW = Date.parse('2026-12-24T06:00:00Z');
const settings = {
  v: 1,
  timeZone: 'Africa/Cairo',
  at: '08:00',
  fields: ['orders'],
  locale: 'en',
  destination: { kind: 'test', address: 'desk' },
};
const rows = [{ at: Date.parse('2026-12-23T09:00:00Z'), orders: 5, items: 9, returns: 1, messages: 0 }];

let journal: ReportJournal;
let destination: TestDestination;
let now: number;
let pass: RunPass;

beforeEach(async () => {
  journal = memoryJournal();
  destination = testDestination();
  now = NOW;
  pass = { org: ORG_A, release: await sealed(REPORT_DOCUMENT), through: ['g-1'] };
});

const run = (members: Partial<ReportRequest> = {}) =>
  runDailyReport({ pass, install: 'i-1', day: '2026-12-23', settings, rows, ...members }, { journal, destination, clock: () => now });

/** The state of every run the install's history shows, the latest day first. */
const states = async (install = 'i-1') => (await journal.history(ORG_A, install)).map((kept) => [kept.day, kept.state.kind]);

describe('a daily report', () => {
  it('is delivered with a receipt, and stays in the install’s history with what was sent', async () => {
    const outcome = await run();
    expect(outcome).toMatchObject({ kind: 'delivered', repeat: false, receipt: { id: 'receipt-1' } });
    expect(destination.taken).toMatchObject([{ address: 'desk', text: expect.stringContaining('Orders: 5') }]);
    const [kept] = await journal.history(ORG_A, 'i-1');
    expect(kept).toMatchObject({ day: '2026-12-23', release: pass.release.digest, state: { kind: 'delivered', receipt: { id: 'receipt-1' } } });
    expect(kept?.key).toBe(destination.taken[0]?.key);
  });

  it('asked for twice is one delivery and one receipt, whatever was changed in between', async () => {
    const first = await run();
    now += 3_600_000;
    const second = await run({ settings: { ...settings, at: '18:00', timeZone: 'Asia/Riyadh', locale: 'ar' }, rows: [] });
    expect(second).toEqual({ ...first, repeat: true });
    expect(destination.taken).toHaveLength(1);
    expect(await states()).toEqual([['2026-12-23', 'delivered']]);
  });

  it('asked for again while it is being sent is one delivery', async () => {
    const answered = meetingOf(2);
    destination.beforeAnswer = answered;
    const first = run();
    await vi.waitFor(() => expect(destination.taken).toHaveLength(1));
    expect(await run()).toEqual({ kind: 'busy' });
    void answered();
    expect(await first).toMatchObject({ kind: 'delivered', repeat: false });
    expect(destination.taken).toHaveLength(1);
  });

  it('is another delivery for another day, install, destination or organisation', async () => {
    await run();
    await run({ day: '2026-12-22' });
    await run({ install: 'i-2' });
    await run({ settings: { ...settings, destination: { kind: 'test', address: 'office' } } });
    await run({ pass: { ...pass, org: ORG_B } });
    expect(new Set(destination.taken.map(({ key }) => key)).size).toBe(5);
    expect((await states()).map(([day]) => day)).toEqual(['2026-12-23', '2026-12-23', '2026-12-22']);
    expect(await journal.history(ORG_B, 'i-1')).toHaveLength(1);
  });
});

describe('a delivery whose answer never came', () => {
  it('is found at the destination, not sent again', async () => {
    destination.mood = 'takes-in-silence';
    expect(await run()).toMatchObject({ kind: 'unknown' });
    expect(await states()).toEqual([['2026-12-23', 'unknown']]);
    destination.mood = 'takes';
    expect(await run()).toMatchObject({ kind: 'delivered', repeat: true, receipt: { id: 'receipt-1' } });
    expect(destination.taken).toHaveLength(1);
    expect(await states()).toEqual([['2026-12-23', 'delivered']]);
  });

  it('stays unknown while the destination says nothing, however often it is run', async () => {
    destination.mood = 'takes-in-silence';
    destination.answersLookups = false;
    await run();
    destination.mood = 'takes';
    now += 30 * 86_400_000;
    for (let time = 0; time < 5; time += 1) expect(await run()).toMatchObject({ kind: 'unknown' });
    expect(destination.taken).toHaveLength(1);
  });

  it('is sent once more when the destination is certain it never came, even when two runs learn it at once', async () => {
    destination.mood = 'never-sees';
    expect(await run()).toMatchObject({ kind: 'unknown' });
    destination.mood = 'takes';
    destination.beforeAnswer = meetingOf(2);
    const outcomes = await Promise.all([run(), run()]);
    expect(outcomes.map(({ kind }) => kind).sort()).toEqual(['busy', 'delivered']);
    expect(destination.taken).toHaveLength(1);
  });

  it('is given its whole time to send again, however long the search for it took', async () => {
    destination.mood = 'never-sees';
    await run();
    destination.mood = 'takes';
    const heard: unknown[] = [];
    destination.beforeAnswer = async () => {
      destination.beforeAnswer = async () => void heard.push(await run());
      now += SENDING_LEASE_MS;
    };
    expect(await run()).toMatchObject({ kind: 'delivered', repeat: false });
    expect(heard).toEqual([{ kind: 'busy' }]);
  });

  it('left by a sender that died is waited for while it could still be sending, then looked for', async () => {
    destination.mood = 'sender-dies';
    await expect(run()).rejects.toThrow('the sender died');
    destination.mood = 'takes';
    now += SENDING_LEASE_MS - 1;
    expect(await run()).toEqual({ kind: 'busy' });
    now += 1;
    expect(await run()).toMatchObject({ kind: 'delivered', repeat: true, receipt: { id: 'receipt-1' } });
    expect(destination.taken).toHaveLength(1);
  });
});

describe('a report that is not sent', () => {
  it('is tried again after a destination’s own refusal, which left nothing there', async () => {
    destination.mood = 'refuses';
    expect(await run()).toMatchObject({ kind: 'refused', why: 'destination' });
    expect(await states()).toEqual([['2026-12-23', 'refused']]);
    destination.mood = 'takes';
    expect(await run()).toMatchObject({ kind: 'delivered', repeat: false });
    expect(await states()).toEqual([['2026-12-23', 'delivered']]);
  });

  it('waits for its day to end where the customer is', async () => {
    now = Date.parse('2026-12-23T21:59:59.999Z');
    expect(await run()).toEqual({ kind: 'refused', why: 'early' });
    now += 1;
    expect(await run()).toMatchObject({ kind: 'delivered' });
  });

  it('is refused before anything is recorded when its day, settings or rows cannot be read', async () => {
    for (const wrong of [{ day: '2026-02-30' }, { day: 'yesterday' }, { settings: { ...settings, v: 2 } }, { rows: [{}] }]) {
      expect(await run(wrong), JSON.stringify(wrong)).toEqual({ kind: 'refused', why: 'malformed' });
    }
    expect(await states()).toEqual([]);
  });

  it('is refused under a release that is not a report, reads other settings, may not deliver there, or asks a person first', async () => {
    // each differs from a release that runs in one member alone, so each refusal is that member's
    const documents = [
      { ...REPORT_DOCUMENT, product: 'content-repost' },
      { ...REPORT_DOCUMENT, settings: [2] },
      { ...REPORT_DOCUMENT, destinations: ['youtube'] },
      { ...REPORT_DOCUMENT, approval: 'each-delivery' },
    ];
    for (const document of documents) {
      const outcome = await run({ pass: { ...pass, release: await sealed(document) } });
      expect(outcome).toEqual({ kind: 'refused', why: 'release' });
    }
    expect(destination.taken).toEqual([]);
  });
});
