import { describe, expect, it } from 'vitest';

import { decidedTiers, TEMPLATE_ORDER, type TemplateId } from '@/lib/templates/catalog';

import { admit, type Install } from './admission';
import { standings } from './standing';
import { foldGrants, type Allowance, type GrantEvent } from './grants';
import { TIER_UNITS, type TierId } from './tiers';

/**
 * Which workflow an organisation may install next, and what it holds (ADR-185, the owner's answer of 2026-12-20 to
 * question 2): the company ranks every workflow in a tier, a package lets the organisation choose workflows up to its
 * ceiling tier and as many as its allowance holds, a medium workflow holds what three basic ones do, and a product
 * bought alone installs without a package.
 */

const ORG = 'org-1';
const OTHER_ORG = 'org-2';
const NOW = Date.parse('2026-12-20T10:00:00Z');
const DAY = 86_400_000;

/** The company's ranking for these tests; `support-triage` is left unranked. */
const TIERS: ReadonlyMap<TemplateId, TierId> = new Map<TemplateId, TierId>([
  ['lead-capture', 'basic'],
  ['order-confirmation', 'basic'],
  ['appointment-reminders', 'basic'],
  ['daily-report', 'medium'],
  ['content-repost', 'high'],
]);

type Granted = Extract<GrantEvent, { kind: 'granted' }>;

function packageOf(grant: string, allowance: Allowance): Granted {
  return { kind: 'granted', key: `evt-${grant}`, org: ORG, grant, products: [], allowance, source: 'test', endsAt: null };
}

/** A workflow a package admitted, holding its tier's units. */
function installOf(id: string, product: TemplateId, tier: TierId, at: number, drawsOn = 'g-plan'): Install {
  return { id, product, drawsOn, tier, units: TIER_UNITS[tier], at };
}

/** A product its grant names, which sits under no ceiling and holds nothing. */
function boughtOf(id: string, product: TemplateId, drawsOn: string): Install {
  return { id, product, drawsOn, tier: null, units: 0, at: NOW };
}

function productOf(grant: string, products: TemplateId[]): Granted {
  return { kind: 'granted', key: `evt-${grant}`, org: ORG, grant, products, allowance: null, source: 'test', endsAt: null };
}

describe('installing a workflow under a package', () => {
  it('never opens a workflow above the package’s ceiling, whatever its allowance', () => {
    const ledger = foldGrants([packageOf('g-small', { ceiling: 'basic', units: 9 })]);
    const input = { ledger, org: ORG, now: NOW, installed: [], tiers: TIERS };

    expect(admit({ ...input, product: 'daily-report' })).toEqual({ admitted: false, why: 'above-ceiling' });
    expect(admit({ ...input, product: 'lead-capture' })).toEqual({ admitted: true, drawsOn: 'g-small', tier: 'basic', units: 1 });
  });

  it('takes two medium workflows or six basic ones for the same allowance, and never one more', () => {
    const ledger = foldGrants([packageOf('g-35', { ceiling: 'medium', units: 6 })]);
    const medium = installOf('i-medium', 'daily-report', 'medium', NOW, 'g-35');
    const basic = installOf('i-basic', 'lead-capture', 'basic', NOW, 'g-35');
    const next = (installed: Install[], product: TemplateId) =>
      admit({ ledger, org: ORG, now: NOW, installed, product, tiers: TIERS });

    expect(next([medium], 'daily-report')).toEqual({ admitted: true, drawsOn: 'g-35', tier: 'medium', units: 3 });
    expect(next([medium, medium], 'daily-report')).toEqual({ admitted: false, why: 'allowance' });
    expect(next([medium, medium], 'lead-capture')).toEqual({ admitted: false, why: 'allowance' });
    expect(next(Array(5).fill(basic), 'lead-capture')).toEqual({ admitted: true, drawsOn: 'g-35', tier: 'basic', units: 1 });
    expect(next(Array(6).fill(basic), 'order-confirmation')).toEqual({ admitted: false, why: 'allowance' });
    expect(next(Array(4).fill(basic), 'daily-report')).toEqual({ admitted: false, why: 'allowance' });
    expect(next(Array(3).fill(basic), 'daily-report')).toEqual({ admitted: true, drawsOn: 'g-35', tier: 'medium', units: 3 });
  });

  it('never takes a workflow the company has not ranked, which only a grant naming it installs', () => {
    const ledger = foldGrants([packageOf('g-big', { ceiling: 'high', units: 100 })]);
    const input = { ledger, org: ORG, now: NOW, installed: [], product: 'support-triage' as const, tiers: TIERS };
    expect(admit(input)).toEqual({ admitted: false, why: 'unranked' });

    const misranked = new Map<TemplateId, TierId>([['support-triage', 'premium' as TierId]]);
    expect(admit({ ...input, tiers: misranked })).toEqual({ admitted: false, why: 'unranked' });

    const named = foldGrants([packageOf('g-big', { ceiling: 'high', units: 100 }), productOf('g-triage', ['support-triage'])]);
    expect(admit({ ...input, ledger: named })).toEqual({ admitted: true, drawsOn: 'g-triage', tier: null, units: 0 });
  });

  it('refuses every workflow whose tier the owner has not decided in the catalogue, whatever the package', () => {
    const ledger = foldGrants([packageOf('g-big', { ceiling: 'high', units: 100 })]);
    for (const product of TEMPLATE_ORDER) {
      const answer = admit({ ledger, org: ORG, now: NOW, installed: [], product, tiers: decidedTiers() });
      expect(answer, product).toEqual({ admitted: false, why: 'unranked' });
    }
  });

  it('draws on the package with the lowest ceiling that can take the workflow, keeping a higher one for what only it opens', () => {
    const ledger = foldGrants([packageOf('g-high', { ceiling: 'high', units: 9 }), packageOf('g-basic', { ceiling: 'basic', units: 2 })]);
    const onBasic = installOf('i-on-basic', 'lead-capture', 'basic', NOW, 'g-basic');
    const next = (installed: Install[], product: TemplateId) =>
      admit({ ledger, org: ORG, now: NOW, installed, product, tiers: TIERS });

    expect(next([], 'lead-capture')).toEqual({ admitted: true, drawsOn: 'g-basic', tier: 'basic', units: 1 });
    expect(next([onBasic, onBasic], 'lead-capture')).toEqual({ admitted: true, drawsOn: 'g-high', tier: 'basic', units: 1 });
    expect(next([], 'daily-report')).toEqual({ admitted: true, drawsOn: 'g-high', tier: 'medium', units: 3 });
  });

  it('counts against a package only the workflows installed under that package', () => {
    const ledger = foldGrants([packageOf('g-a', { ceiling: 'medium', units: 3 }), packageOf('g-b', { ceiling: 'medium', units: 3 })]);
    const onA = installOf('i-on-a', 'daily-report', 'medium', NOW, 'g-a');
    expect(admit({ ledger, org: ORG, now: NOW, installed: [onA], product: 'daily-report', tiers: TIERS })).toEqual({
      admitted: true,
      drawsOn: 'g-b',
      tier: 'medium',
      units: 3,
    });
  });

  it('admits nothing through a package that was refunded, has ended, or is another organisation’s', () => {
    const month = { ...packageOf('g-month', { ceiling: 'high', units: 9 }), endsAt: NOW + DAY };
    const refunded = packageOf('g-refunded', { ceiling: 'high', units: 9 });
    const foreign = { ...packageOf('g-foreign', { ceiling: 'high', units: 9 }), org: OTHER_ORG };
    const ledger = foldGrants([
      month,
      refunded,
      foreign,
      { kind: 'revoked', key: 'evt-refund', org: ORG, grant: 'g-refunded', reason: 'refund' },
    ]);
    const at = (now: number) => admit({ ledger, org: ORG, now, installed: [], product: 'lead-capture', tiers: TIERS });

    expect(at(NOW + DAY - 1)).toEqual({ admitted: true, drawsOn: 'g-month', tier: 'basic', units: 1 });
    expect(at(NOW + DAY)).toEqual({ admitted: false, why: 'no-right' });
  });
});

describe('a package that becomes smaller at the end of its paid period', () => {
  const PERIOD_END = NOW + DAY;

  /** The organisation chose a smaller package; the provider makes the change when the period already paid for ends. */
  function smallerFrom(from: number, allowance: Allowance, key = 'evt-smaller'): GrantEvent {
    return { kind: 'changed', key, org: ORG, grant: 'g-plan', from, products: [], allowance };
  }

  it('keeps opening the larger package’s tiers until the period ends, and only the smaller one’s after', () => {
    const ledger = foldGrants([packageOf('g-plan', { ceiling: 'high', units: 9 }), smallerFrom(PERIOD_END, { ceiling: 'basic', units: 3 })]);
    const at = (now: number) => admit({ ledger, org: ORG, now, installed: [], product: 'daily-report', tiers: TIERS });

    expect(at(PERIOD_END - 1)).toEqual({ admitted: true, drawsOn: 'g-plan', tier: 'medium', units: 3 });
    expect(at(PERIOD_END)).toEqual({ admitted: false, why: 'above-ceiling' });
  });

  it('runs a workflow above the smaller ceiling to the end of the period, then pauses it, and runs it again on a larger package', () => {
    const report: Install = { id: 'i-report', product: 'daily-report', drawsOn: 'g-plan', tier: 'medium', units: 3, at: NOW - DAY };
    const plan = [packageOf('g-plan', { ceiling: 'high', units: 9 }), smallerFrom(PERIOD_END, { ceiling: 'basic', units: 3 })];
    const larger = smallerFrom(PERIOD_END + DAY, { ceiling: 'medium', units: 6 }, 'evt-larger');
    const at = (events: GrantEvent[], now: number) => standings({ ledger: foldGrants(events), org: ORG, now, installed: [report] });

    expect(at(plan, PERIOD_END - 1)).toEqual([{ install: report, runs: true }]);
    expect(at(plan, PERIOD_END)).toEqual([{ install: report, runs: false, why: 'above-ceiling' }]);
    expect(at([...plan, larger], PERIOD_END + DAY)).toEqual([{ install: report, runs: true }]);
  });

  it('keeps the oldest running when the smaller allowance cannot hold them all, and lets a small one use what is left', () => {
    const ledger = foldGrants([packageOf('g-plan', { ceiling: 'medium', units: 9 }), smallerFrom(PERIOD_END, { ceiling: 'medium', units: 4 })]);
    const first = installOf('i-1', 'daily-report', 'medium', NOW - 3 * DAY);
    const second = installOf('i-2', 'daily-report', 'medium', NOW - 2 * DAY);
    const third = installOf('i-3', 'lead-capture', 'basic', NOW - DAY);

    expect(standings({ ledger, org: ORG, now: PERIOD_END, installed: [third, second, first] })).toEqual([
      { install: third, runs: true },
      { install: second, runs: false, why: 'allowance' },
      { install: first, runs: true },
    ]);
  });

  it('keeps the units of a paused workflow held, so nothing new fits until the organisation removes one', () => {
    const ledger = foldGrants([packageOf('g-plan', { ceiling: 'medium', units: 9 }), smallerFrom(PERIOD_END, { ceiling: 'medium', units: 4 })]);
    const first = installOf('i-1', 'daily-report', 'medium', NOW - 3 * DAY);
    const second = installOf('i-2', 'daily-report', 'medium', NOW - 2 * DAY);
    const third = installOf('i-3', 'lead-capture', 'basic', NOW - DAY);
    const next = (installed: Install[]) => admit({ ledger, org: ORG, now: PERIOD_END, installed, product: 'lead-capture', tiers: TIERS });

    expect(next([first, second, third])).toEqual({ admitted: false, why: 'allowance' });
    expect(standings({ ledger, org: ORG, now: PERIOD_END, installed: [second, third] })).toEqual([
      { install: second, runs: true },
      { install: third, runs: true },
    ]);
  });

  it('pauses what a change stops giving: a product it no longer names, and every workflow once it is no longer a package', () => {
    const plan: GrantEvent = { ...packageOf('g-plan', { ceiling: 'high', units: 9 }), products: ['daily-report'] };
    const productOnly: GrantEvent = { kind: 'changed', key: 'evt-only', org: ORG, grant: 'g-plan', from: PERIOD_END, products: ['content-repost'], allowance: null };
    const ledger = foldGrants([plan, productOnly]);
    const named: Install = { ...boughtOf('i-named', 'daily-report', 'g-plan'), at: NOW - 2 * DAY };
    const chosen = installOf('i-chosen', 'lead-capture', 'basic', NOW - DAY);
    const at = (now: number) => standings({ ledger, org: ORG, now, installed: [named, chosen] });

    expect(at(PERIOD_END - 1)).toEqual([{ install: named, runs: true }, { install: chosen, runs: true }]);
    expect(at(PERIOD_END)).toEqual([
      { install: named, runs: false, why: 'not-given' },
      { install: chosen, runs: false, why: 'not-given' },
    ]);
    const report = (now: number) => admit({ ledger, org: ORG, now, installed: [], product: 'daily-report', tiers: TIERS });
    expect(report(PERIOD_END - 1)).toEqual({ admitted: true, drawsOn: 'g-plan', tier: null, units: 0 });
    expect(report(PERIOD_END)).toEqual({ admitted: false, why: 'no-right' });
  });
});

describe('installing a product bought alone', () => {
  const report = boughtOf('i-report', 'daily-report', 'g-report');

  it('installs it without a package, above any package’s ceiling, and holds no units', () => {
    const ledger = foldGrants([packageOf('g-small', { ceiling: 'basic', units: 3 }), productOf('g-repost', ['content-repost'])]);
    expect(admit({ ledger, org: ORG, now: NOW, installed: [], product: 'content-repost', tiers: TIERS })).toEqual({
      admitted: true,
      drawsOn: 'g-repost',
      tier: null,
      units: 0,
    });
  });

  it('installs it once for each grant that names it, and takes a second copy from the package', () => {
    const ledger = foldGrants([productOf('g-report', ['daily-report']), packageOf('g-35', { ceiling: 'medium', units: 6 })]);
    const next = (installed: Install[]) =>
      admit({ ledger, org: ORG, now: NOW, installed, product: 'daily-report', tiers: TIERS });

    expect(next([])).toEqual({ admitted: true, drawsOn: 'g-report', tier: null, units: 0 });
    expect(next([report])).toEqual({ admitted: true, drawsOn: 'g-35', tier: 'medium', units: 3 });
  });

  it('gives one install of each product a bundle names', () => {
    const ledger = foldGrants([productOf('g-bundle', ['daily-report', 'lead-capture'])]);
    const reportOnBundle = boughtOf('i-report-bundle', 'daily-report', 'g-bundle');
    const next = (installed: Install[], product: TemplateId) =>
      admit({ ledger, org: ORG, now: NOW, installed, product, tiers: TIERS });

    expect(next([reportOnBundle], 'lead-capture')).toEqual({ admitted: true, drawsOn: 'g-bundle', tier: null, units: 0 });
    expect(next([reportOnBundle], 'daily-report')).toEqual({ admitted: false, why: 'installed' });
  });

  it('says the product is installed already when every grant naming it is in use and nothing else can take it', () => {
    const ledger = foldGrants([productOf('g-report', ['daily-report'])]);
    const next = (installed: Install[], product: TemplateId) =>
      admit({ ledger, org: ORG, now: NOW, installed, product, tiers: TIERS });

    expect(next([report], 'daily-report')).toEqual({ admitted: false, why: 'installed' });
    expect(next([report], 'lead-capture')).toEqual({ admitted: false, why: 'no-right' });

    const withSmallPackage = foldGrants([productOf('g-report', ['daily-report']), packageOf('g-small', { ceiling: 'basic', units: 3 })]);
    expect(admit({ ledger: withSmallPackage, org: ORG, now: NOW, installed: [report], product: 'daily-report', tiers: TIERS })).toEqual({
      admitted: false,
      why: 'installed',
    });
  });
});

describe('a record that is not whole', () => {
  it('records a package whose allowance is not whole units under a known tier as a conflict, and gives nothing', () => {
    const bad: Allowance[] = [
      { ceiling: 'basic', units: -1 },
      { ceiling: 'basic', units: 1.5 },
      { ceiling: 'basic', units: Number.NaN },
      { ceiling: 'basic', units: Number.POSITIVE_INFINITY },
      { ceiling: 'premium' as TierId, units: 3 },
    ];
    for (const allowance of bad) {
      const ledger = foldGrants([packageOf('g-bad', allowance)]);
      expect(ledger.conflicts).toEqual([{ key: 'evt-g-bad', why: 'malformed' }]);
      expect(ledger.receipts.get('evt-g-bad')?.outcome).toBe('refused');
      expect(admit({ ledger, org: ORG, now: NOW, installed: [], product: 'lead-capture', tiers: TIERS })).toEqual({
        admitted: false,
        why: 'no-right',
      });
    }
  });

  it('finds no room in a package when an install under it carries units that are not whole', () => {
    const ledger = foldGrants([packageOf('g-35', { ceiling: 'medium', units: 6 })]);
    for (const units of [-3, 0.5, Number.NaN]) {
      const bad: Install = { ...installOf('i-bad', 'lead-capture', 'basic', NOW, 'g-35'), units };
      expect(admit({ ledger, org: ORG, now: NOW, installed: [bad], product: 'lead-capture', tiers: TIERS })).toEqual({
        admitted: false,
        why: 'malformed',
      });
    }
  });
});
