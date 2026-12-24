import { beforeAll, describe, expect, it } from 'vitest';

import { foldGrants, type GrantEvent, type Ledger } from '@/lib/entitlements/grants';
import { nextDue } from '@/lib/templates/daily-report/calendar';
import { runDailyReport } from '@/lib/templates/daily-report/run';
import { templateState } from '@/lib/templates/catalog';
import { memoryJournal, testDestination } from '@/test/report-doubles';
import { ORG_A, ORG_B, PRIVATE_REPORT_DOCUMENT, REPORT_DOCUMENT, SHORTS_DOCUMENT, sealed } from '@/test/releases';

import { passFor, releasesSeenBy } from './access';
import { placeInstall, type Allocation, type Placement } from './placement';
import type { Release } from './release';

/**
 * Backlog D end to end (`NewVisionRust/MASTER-PLAN.md` §12, R04, R05, R07, R14): Long to Shorts and the daily report in
 * one bundle, on one server, with a private edition of the report, from the grant event to the receipt. Everything
 * outside is a double, so nothing here can order, charge or send.
 */

const NOW = Date.parse('2026-12-24T05:00:00Z');
const SERVER_SIZE = { millicpus: 4_000, memoryMb: 8_192, scratchMb: 200_000, stages: 3 };
const slotOf = (org: string): Allocation => ({ id: `slot-of-${org}`, org, size: SERVER_SIZE });

const grantTo = (org: string, grant: string, products: ('content-repost' | 'daily-report')[]): GrantEvent => ({
  kind: 'granted',
  key: `evt-${grant}`,
  org,
  grant,
  products,
  allowance: null,
  source: 'test',
  endsAt: null,
});
const bundle = grantTo(ORG_A, 'g-bundle', ['content-repost', 'daily-report']);
const alone = grantTo(ORG_A, 'g-alone', ['daily-report']);
const refund: GrantEvent = { kind: 'revoked', key: 'evt-refund', org: ORG_A, grant: 'g-bundle', reason: 'refund' };

let shorts: Release;
let report: Release;
let privateReport: Release;
let releases: readonly Release[];

beforeAll(async () => {
  [shorts, report, privateReport] = await Promise.all([sealed(SHORTS_DOCUMENT), sealed(REPORT_DOCUMENT), sealed(PRIVATE_REPORT_DOCUMENT)]);
  releases = [shorts, report, privateReport];
});

const pass = (ledger: Ledger, org: string, release: Release) => passFor({ releases, ledger, org, now: NOW, installed: [], release: release.digest });

/** Installs what each release asks for, one after another, on the organisation's own server; what is refused is left out. */
function installAll(ledger: Ledger, org: string, wanted: readonly Release[]): readonly Placement[] {
  return wanted.reduce<readonly Placement[]>((installed, { digest }, index) => {
    const input = { releases, ledger, org, now: NOW, tiers: new Map(), installed, allocation: slotOf(org), release: digest, id: `i-${index}` };
    const answer = placeInstall(input);
    return answer.placed ? [...installed, answer.placement] : installed;
  }, []);
}

describe('two products in one bundle', () => {
  it('share one server, once each, however often the grant is delivered', () => {
    const ledger = foldGrants(Array.from({ length: 50 }, () => bundle));
    const installed = installAll(ledger, ORG_A, [shorts, report, shorts, report]);
    expect(installed.map(({ product, allocation }) => [product, allocation])).toEqual([
      ['content-repost', slotOf(ORG_A).id],
      ['daily-report', slotOf(ORG_A).id],
    ]);
  });

  it('go when the bundle is refunded, except the one granted on its own, which installs on the same server', () => {
    const ledger = foldGrants([bundle, alone, refund]);
    expect(pass(ledger, ORG_A, shorts)).toEqual({ ok: false, why: 'no-right' });
    expect(pass(ledger, ORG_A, report)).toMatchObject({ ok: true, pass: { through: ['g-alone'] } });
    expect(installAll(ledger, ORG_A, [shorts, report])).toMatchObject([
      { product: 'daily-report', drawsOn: 'g-alone', allocation: slotOf(ORG_A).id },
    ]);
  });
});

describe('a private edition of the report', () => {
  const ledger = foldGrants([bundle, grantTo(ORG_B, 'g-b', ['content-repost', 'daily-report'])]);

  it('runs for its organisation at its due moment, to one receipt', async () => {
    const access = pass(ledger, ORG_A, privateReport);
    if (!access.ok) throw new Error(access.why);
    const settings = {
      v: 1,
      timeZone: 'Africa/Cairo',
      at: '08:00',
      fields: ['orders', 'returns'],
      locale: 'en',
      destination: { kind: 'test', address: 'desk' },
    };
    const { day, at } = nextDue(settings, NOW);
    const tools = { journal: memoryJournal(), destination: testDestination(), clock: () => at };
    const rows = [{ at: Date.parse('2026-12-23T12:00:00Z'), orders: 4, items: 6, returns: 1, messages: 2 }];
    const request = { pass: access.pass, install: 'i-0', day, settings, rows };
    for (let time = 0; time < 3; time += 1) expect(await runDailyReport(request, tools)).toMatchObject({ kind: 'delivered', repeat: time > 0 });
    expect(tools.destination.taken).toHaveLength(1);
    expect(await tools.journal.history(ORG_A, 'i-0')).toMatchObject([{ day: '2026-12-23', release: privateReport.digest }]);
  });

  it('is not listed, installed or run for another organisation that holds the same product', () => {
    expect(releasesSeenBy(releases, ORG_B)).toEqual([shorts, report]);
    expect(installAll(ledger, ORG_B, [privateReport])).toEqual([]);
    expect(pass(ledger, ORG_B, privateReport)).toEqual({ ok: false, why: 'unknown' });
    expect(pass(ledger, ORG_B, report).ok).toBe(true);
  });
});

it('changes nothing a customer sees: both products are still soon', () => {
  expect([templateState('content-repost'), templateState('daily-report')]).toEqual(['soon', 'soon']);
});
