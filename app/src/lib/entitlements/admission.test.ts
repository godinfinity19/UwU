import { describe, expect, it } from 'vitest';

import type { TemplateId } from '@/lib/templates/catalog';

import { admit, holds, type Install } from './admission';
import { foldGrants, type Allowance, type GrantEvent } from './grants';
import type { TierId } from './tiers';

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

function productOf(grant: string, products: TemplateId[]): Granted {
  return { kind: 'granted', key: `evt-${grant}`, org: ORG, grant, products, allowance: null, source: 'test', endsAt: null };
}

describe('installing a workflow under a package', () => {
  it('never opens a workflow above the package’s ceiling, whatever its allowance', () => {
    const ledger = foldGrants([packageOf('g-small', { ceiling: 'basic', units: 9 })]);
    const input = { ledger, org: ORG, now: NOW, installed: [], tiers: TIERS };

    expect(admit({ ...input, product: 'daily-report' })).toEqual({ admitted: false, why: 'above-ceiling' });
    expect(admit({ ...input, product: 'lead-capture' })).toEqual({ admitted: true, drawsOn: 'g-small', units: 1 });
  });

  it('takes two medium workflows or six basic ones for the same allowance, and never one more', () => {
    const ledger = foldGrants([packageOf('g-35', { ceiling: 'medium', units: 6 })]);
    const medium: Install = { product: 'daily-report', drawsOn: 'g-35', units: 3 };
    const basic: Install = { product: 'lead-capture', drawsOn: 'g-35', units: 1 };
    const next = (installed: Install[], product: TemplateId) =>
      admit({ ledger, org: ORG, now: NOW, installed, product, tiers: TIERS });

    expect(next([medium], 'daily-report')).toEqual({ admitted: true, drawsOn: 'g-35', units: 3 });
    expect(next([medium, medium], 'daily-report')).toEqual({ admitted: false, why: 'allowance' });
    expect(next([medium, medium], 'lead-capture')).toEqual({ admitted: false, why: 'allowance' });
    expect(next(Array(5).fill(basic), 'lead-capture')).toEqual({ admitted: true, drawsOn: 'g-35', units: 1 });
    expect(next(Array(6).fill(basic), 'order-confirmation')).toEqual({ admitted: false, why: 'allowance' });
    expect(next(Array(4).fill(basic), 'daily-report')).toEqual({ admitted: false, why: 'allowance' });
    expect(next(Array(3).fill(basic), 'daily-report')).toEqual({ admitted: true, drawsOn: 'g-35', units: 3 });
  });

  it('never takes a workflow the company has not ranked, which only a grant naming it installs', () => {
    const ledger = foldGrants([packageOf('g-big', { ceiling: 'high', units: 100 })]);
    const input = { ledger, org: ORG, now: NOW, installed: [], product: 'support-triage' as const, tiers: TIERS };
    expect(admit(input)).toEqual({ admitted: false, why: 'unranked' });

    const misranked = new Map<TemplateId, TierId>([['support-triage', 'premium' as TierId]]);
    expect(admit({ ...input, tiers: misranked })).toEqual({ admitted: false, why: 'unranked' });

    const named = foldGrants([packageOf('g-big', { ceiling: 'high', units: 100 }), productOf('g-triage', ['support-triage'])]);
    expect(admit({ ...input, ledger: named })).toEqual({ admitted: true, drawsOn: 'g-triage', units: 0 });
  });

  it('draws on the package with the lowest ceiling that can take the workflow, keeping a higher one for what only it opens', () => {
    const ledger = foldGrants([packageOf('g-high', { ceiling: 'high', units: 9 }), packageOf('g-basic', { ceiling: 'basic', units: 2 })]);
    const onBasic: Install = { product: 'lead-capture', drawsOn: 'g-basic', units: 1 };
    const next = (installed: Install[], product: TemplateId) =>
      admit({ ledger, org: ORG, now: NOW, installed, product, tiers: TIERS });

    expect(next([], 'lead-capture')).toEqual({ admitted: true, drawsOn: 'g-basic', units: 1 });
    expect(next([onBasic, onBasic], 'lead-capture')).toEqual({ admitted: true, drawsOn: 'g-high', units: 1 });
    expect(next([], 'daily-report')).toEqual({ admitted: true, drawsOn: 'g-high', units: 3 });
  });

  it('counts against a package only the workflows installed under that package', () => {
    const ledger = foldGrants([packageOf('g-a', { ceiling: 'medium', units: 3 }), packageOf('g-b', { ceiling: 'medium', units: 3 })]);
    const onA: Install = { product: 'daily-report', drawsOn: 'g-a', units: 3 };
    expect(admit({ ledger, org: ORG, now: NOW, installed: [onA], product: 'daily-report', tiers: TIERS })).toEqual({
      admitted: true,
      drawsOn: 'g-b',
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

    expect(at(NOW + DAY - 1)).toEqual({ admitted: true, drawsOn: 'g-month', units: 1 });
    expect(at(NOW + DAY)).toEqual({ admitted: false, why: 'no-right' });
  });
});

describe('installing a product bought alone', () => {
  const report: Install = { product: 'daily-report', drawsOn: 'g-report', units: 0 };

  it('installs it without a package, above any package’s ceiling, and holds no units', () => {
    const ledger = foldGrants([packageOf('g-small', { ceiling: 'basic', units: 3 }), productOf('g-repost', ['content-repost'])]);
    expect(admit({ ledger, org: ORG, now: NOW, installed: [], product: 'content-repost', tiers: TIERS })).toEqual({
      admitted: true,
      drawsOn: 'g-repost',
      units: 0,
    });
  });

  it('installs it once for each grant that names it, and takes a second copy from the package', () => {
    const ledger = foldGrants([productOf('g-report', ['daily-report']), packageOf('g-35', { ceiling: 'medium', units: 6 })]);
    const next = (installed: Install[]) =>
      admit({ ledger, org: ORG, now: NOW, installed, product: 'daily-report', tiers: TIERS });

    expect(next([])).toEqual({ admitted: true, drawsOn: 'g-report', units: 0 });
    expect(next([report])).toEqual({ admitted: true, drawsOn: 'g-35', units: 3 });
  });

  it('gives one install of each product a bundle names', () => {
    const ledger = foldGrants([productOf('g-bundle', ['daily-report', 'lead-capture'])]);
    const reportOnBundle: Install = { product: 'daily-report', drawsOn: 'g-bundle', units: 0 };
    const next = (installed: Install[], product: TemplateId) =>
      admit({ ledger, org: ORG, now: NOW, installed, product, tiers: TIERS });

    expect(next([reportOnBundle], 'lead-capture')).toEqual({ admitted: true, drawsOn: 'g-bundle', units: 0 });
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

describe('the right of a workflow already installed', () => {
  const underPackage: Install = { product: 'daily-report', drawsOn: 'g-35', units: 3 };
  const bought: Install = { product: 'content-repost', drawsOn: 'g-repost', units: 0 };
  const refund: GrantEvent = { kind: 'revoked', key: 'evt-refund', org: ORG, grant: 'g-35', reason: 'refund' };
  const grants = [packageOf('g-35', { ceiling: 'medium', units: 6 }), productOf('g-repost', ['content-repost'])];

  it('holds while the grant it was installed under holds', () => {
    const ledger = foldGrants(grants);
    expect(holds({ ledger, org: ORG, now: NOW, install: underPackage })).toBe(true);
    expect(holds({ ledger, org: ORG, now: NOW, install: bought })).toBe(true);
  });

  it('stops with a refunded package, and leaves a product bought alone running', () => {
    const ledger = foldGrants([...grants, refund]);
    expect(holds({ ledger, org: ORG, now: NOW, install: underPackage })).toBe(false);
    expect(holds({ ledger, org: ORG, now: NOW, install: bought })).toBe(true);
  });

  it('stops when its grant ends, and never holds through a grant that is not its organisation’s or does not give it', () => {
    const ledger = foldGrants([{ ...packageOf('g-35', { ceiling: 'medium', units: 6 }), endsAt: NOW + DAY }, productOf('g-repost', ['content-repost'])]);
    expect(holds({ ledger, org: ORG, now: NOW + DAY - 1, install: underPackage })).toBe(true);
    expect(holds({ ledger, org: ORG, now: NOW + DAY, install: underPackage })).toBe(false);
    expect(holds({ ledger, org: OTHER_ORG, now: NOW, install: bought })).toBe(false);
    expect(holds({ ledger, org: ORG, now: NOW, install: { ...bought, product: 'lead-capture' } })).toBe(false);
    expect(holds({ ledger, org: ORG, now: NOW, install: { ...bought, drawsOn: 'g-unknown' } })).toBe(false);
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
      const bad: Install = { product: 'lead-capture', drawsOn: 'g-35', units };
      expect(admit({ ledger, org: ORG, now: NOW, installed: [bad], product: 'lead-capture', tiers: TIERS })).toEqual({
        admitted: false,
        why: 'malformed',
      });
    }
  });
});
