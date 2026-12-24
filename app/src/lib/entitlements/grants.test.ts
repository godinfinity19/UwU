import { describe, expect, it } from 'vitest';

import { foldGrants, rightsFor, termsAt, type GrantEvent, type Ledger } from './grants';

/**
 * Who may use which product (V6 slice 5, ADR-184; V6 review R04, R07; `NewVisionRust/MASTER-PLAN.md` §5 step 2): a
 * right comes from a grant, a grant has a source and covers one product or a bundle of them, and the fold reads the
 * events in the order they were recorded. A repeated event changes nothing, the same key with other contents is a
 * conflict, a revoke touches only its own grant in its own organisation, a revoke that arrives before its grant still
 * wins, and nothing about a grant orders or cancels a server.
 */

const ORG = 'org-1';
const OTHER_ORG = 'org-2';
const NOW = Date.parse('2026-12-20T10:00:00Z');
const DAY = 86_400_000;

const bundle: GrantEvent = {
  kind: 'granted',
  key: 'evt-bundle-1',
  org: ORG,
  grant: 'g-bundle',
  products: ['content-repost', 'daily-report'],
  allowance: null,
  source: 'test',
  endsAt: null,
};

const direct: GrantEvent = {
  kind: 'granted',
  key: 'evt-direct-1',
  org: ORG,
  grant: 'g-direct',
  products: ['content-repost'],
  allowance: null,
  source: 'test',
  endsAt: null,
};

const revokeBundle: GrantEvent = { kind: 'revoked', key: 'evt-revoke-1', org: ORG, grant: 'g-bundle', reason: 'refund' };

describe('the rights a set of grants gives', () => {
  it('gives every product a bundle covers, and nothing it does not', () => {
    const ledger = foldGrants([bundle]);
    expect(rightsFor(ledger, ORG, 'content-repost', NOW)).toEqual({ has: true, through: ['g-bundle'] });
    expect(rightsFor(ledger, ORG, 'daily-report', NOW).has).toBe(true);
    expect(rightsFor(ledger, ORG, 'lead-capture', NOW)).toEqual({ has: false, through: [] });
  });

  it('keeps a direct grant when the bundle covering the same product is revoked', () => {
    const ledger = foldGrants([bundle, direct, revokeBundle]);
    expect(rightsFor(ledger, ORG, 'content-repost', NOW)).toEqual({ has: true, through: ['g-direct'] });
    expect(rightsFor(ledger, ORG, 'daily-report', NOW).has).toBe(false);
  });

  it('grants once for an event repeated fifty times', () => {
    const ledger = foldGrants(Array.from({ length: 50 }, () => bundle));
    expect(ledger.grants.size).toBe(1);
    expect(ledger.receipts.get('evt-bundle-1')?.outcome).toBe('applied');
    expect(ledger.repeats).toBe(49);
    expect(ledger.conflicts).toEqual([]);
  });

  it('treats the same products in another order as the same event', () => {
    const reordered: GrantEvent = { ...bundle, products: ['daily-report', 'content-repost'] };
    const ledger = foldGrants([bundle, reordered]);
    expect(ledger.repeats).toBe(1);
    expect(ledger.conflicts).toEqual([]);
  });

  it('counts a package’s terms as part of its event, so other terms under the same key are a conflict', () => {
    const terms: GrantEvent = { ...bundle, products: [], allowance: { ceiling: 'medium', units: 6 } };
    expect(foldGrants([terms, { ...terms }]).repeats).toBe(1);
    expect(foldGrants([terms, { ...terms, allowance: { ceiling: 'medium', units: 9 } }]).conflicts).toEqual([
      { key: 'evt-bundle-1', why: 'key-reused' },
    ]);
    expect(foldGrants([terms, { ...terms, allowance: { ceiling: 'high', units: 6 } }]).conflicts).toEqual([
      { key: 'evt-bundle-1', why: 'key-reused' },
    ]);
    expect(foldGrants([terms, { ...terms, allowance: null }]).conflicts).toEqual([{ key: 'evt-bundle-1', why: 'key-reused' }]);
  });

  it('refuses an event whose key was used for other contents, and says so', () => {
    const changed: GrantEvent = { ...bundle, products: ['lead-capture'] };
    const ledger = foldGrants([bundle, changed]);
    expect(ledger.conflicts).toEqual([{ key: 'evt-bundle-1', why: 'key-reused' }]);
    expect(rightsFor(ledger, ORG, 'lead-capture', NOW).has).toBe(false);
  });

  it('never lets one organisation revoke or use another organisation’s grant', () => {
    const foreignRevoke: GrantEvent = { ...revokeBundle, key: 'evt-foreign', org: OTHER_ORG };
    const ledger = foldGrants([bundle, foreignRevoke]);
    expect(rightsFor(ledger, ORG, 'content-repost', NOW).has).toBe(true);
    expect(rightsFor(ledger, OTHER_ORG, 'content-repost', NOW).has).toBe(false);
    expect(ledger.conflicts).toEqual([{ key: 'evt-foreign', why: 'foreign-grant' }]);
  });

  it('refuses a grant id that another organisation already holds', () => {
    const stolen: GrantEvent = { ...bundle, key: 'evt-stolen', org: OTHER_ORG };
    const ledger = foldGrants([bundle, stolen]);
    expect(rightsFor(ledger, OTHER_ORG, 'content-repost', NOW).has).toBe(false);
    expect(ledger.conflicts).toEqual([{ key: 'evt-stolen', why: 'foreign-grant' }]);
  });

  it('never reopens a revoked grant, whether replayed under its first key or sent under a new one', () => {
    const reissued: GrantEvent = { ...bundle, key: 'evt-bundle-2' };
    const ledger = foldGrants([bundle, revokeBundle, bundle, reissued]);
    expect(rightsFor(ledger, ORG, 'content-repost', NOW).has).toBe(false);
    expect(ledger.repeats).toBe(1);
    expect(ledger.conflicts).toEqual([{ key: 'evt-bundle-2', why: 'grant-exists' }]);
  });

  it('ends a right at its grant’s end, and keeps the grant for its history', () => {
    const month: GrantEvent = { ...direct, endsAt: NOW + DAY };
    const ledger = foldGrants([month]);
    expect(rightsFor(ledger, ORG, 'content-repost', NOW + DAY - 1).has).toBe(true);
    expect(rightsFor(ledger, ORG, 'content-repost', NOW + DAY).has).toBe(false);
    expect(ledger.grants.get('g-direct')?.endsAt).toBe(NOW + DAY);
  });

  it('keeps a revoked grant with why it was revoked, so a refund leaves a record', () => {
    const ledger = foldGrants([bundle, revokeBundle]);
    expect(ledger.grants.get('g-bundle')?.revoked).toEqual({ reason: 'refund', key: 'evt-revoke-1' });
    expect(ledger.grants.get('g-bundle')?.grantedBy).toBe('evt-bundle-1');
  });

  it('keeps the first revoke when a second one arrives for the same grant', () => {
    const again: GrantEvent = { ...revokeBundle, key: 'evt-revoke-2', reason: 'chargeback' };
    const ledger = foldGrants([bundle, revokeBundle, again]);
    expect(ledger.grants.get('g-bundle')?.revoked).toEqual({ reason: 'refund', key: 'evt-revoke-1' });
    expect(ledger.conflicts).toEqual([{ key: 'evt-revoke-2', why: 'already-revoked' }]);
  });

  it('holds a revoke that arrives before its grant, so the grant is born revoked', () => {
    const early = foldGrants([revokeBundle]);
    expect(early.receipts.get('evt-revoke-1')?.outcome).toBe('held');
    expect(early.grants.size).toBe(0);
    expect(early.waiting.get('g-bundle')).toHaveLength(1);

    const ledger = foldGrants([revokeBundle, bundle]);
    expect(rightsFor(ledger, ORG, 'content-repost', NOW).has).toBe(false);
    expect(ledger.grants.get('g-bundle')?.revoked).toEqual({ reason: 'refund', key: 'evt-revoke-1' });
    expect(ledger.waiting.size).toBe(0);
    expect(ledger.conflicts).toEqual([]);
  });

  it('keeps the first of two early revokes, as it would once the grant was there', () => {
    const again: GrantEvent = { ...revokeBundle, key: 'evt-revoke-2', reason: 'chargeback' };
    const ledger = foldGrants([revokeBundle, again, bundle]);
    expect(ledger.grants.get('g-bundle')?.revoked).toEqual({ reason: 'refund', key: 'evt-revoke-1' });
    expect(ledger.conflicts).toEqual([{ key: 'evt-revoke-2', why: 'already-revoked' }]);
  });

  it('lets no organisation block another organisation’s grant with an early revoke', () => {
    const foreignEarly: GrantEvent = { ...revokeBundle, key: 'evt-foreign-early', org: OTHER_ORG };
    const ledger = foldGrants([foreignEarly, bundle]);
    expect(rightsFor(ledger, ORG, 'content-repost', NOW).has).toBe(true);
    expect(ledger.conflicts).toEqual([{ key: 'evt-foreign-early', why: 'foreign-grant' }]);
  });
});

describe('a change of a grant’s terms', () => {
  const PERIOD_END = NOW + DAY;
  const plan: GrantEvent = { ...bundle, products: [], allowance: { ceiling: 'high', units: 9 } };
  const smaller: GrantEvent = {
    kind: 'changed',
    key: 'evt-smaller',
    org: ORG,
    grant: 'g-bundle',
    from: PERIOD_END,
    products: [],
    allowance: { ceiling: 'basic', units: 3 },
  };
  const allowanceAt = (ledger: Ledger, now: number) => {
    const grant = ledger.grants.get('g-bundle');
    return grant === undefined ? undefined : termsAt(grant, now).allowance;
  };

  it('gives the new terms from the moment they take effect, and the old ones before it', () => {
    const narrower: GrantEvent = { ...smaller, products: ['content-repost'], allowance: null };
    const ledger = foldGrants([bundle, narrower]);
    expect(rightsFor(ledger, ORG, 'daily-report', PERIOD_END - 1).has).toBe(true);
    expect(rightsFor(ledger, ORG, 'daily-report', PERIOD_END).has).toBe(false);
    expect(rightsFor(ledger, ORG, 'content-repost', PERIOD_END).has).toBe(true);
  });

  it('counts a repeated change once, and the same key with another moment or other terms as a conflict', () => {
    expect(foldGrants([plan, smaller, { ...smaller }]).repeats).toBe(1);
    expect(foldGrants([plan, smaller, { ...smaller, from: PERIOD_END + 1 }]).conflicts).toEqual([{ key: 'evt-smaller', why: 'key-reused' }]);
    expect(foldGrants([plan, smaller, { ...smaller, allowance: { ceiling: 'basic', units: 4 } }]).conflicts).toEqual([
      { key: 'evt-smaller', why: 'key-reused' },
    ]);
  });

  it('gives each change from its own moment, and lets a choice recorded later win from its moment on', () => {
    const nextMonth: GrantEvent = { ...smaller, key: 'evt-next-month', from: PERIOD_END + 30 * DAY, allowance: { ceiling: 'medium', units: 6 } };
    const keptLarge: GrantEvent = { ...smaller, key: 'evt-kept', allowance: { ceiling: 'high', units: 9 } };
    const ledger = foldGrants([plan, smaller, nextMonth]);
    expect(allowanceAt(ledger, PERIOD_END)).toEqual({ ceiling: 'basic', units: 3 });
    expect(allowanceAt(ledger, PERIOD_END + 30 * DAY)).toEqual({ ceiling: 'medium', units: 6 });

    const changedMind = foldGrants([plan, smaller, nextMonth, keptLarge]);
    expect(allowanceAt(changedMind, PERIOD_END)).toEqual({ ceiling: 'high', units: 9 });
    expect(allowanceAt(changedMind, PERIOD_END + 30 * DAY)).toEqual({ ceiling: 'high', units: 9 });
  });

  it('holds a change that arrives before its grant, and applies it once the grant is recorded', () => {
    const early = foldGrants([smaller]);
    expect(early.receipts.get('evt-smaller')?.outcome).toBe('held');
    expect(early.waiting.get('g-bundle')).toHaveLength(1);

    const ledger = foldGrants([smaller, plan]);
    expect(allowanceAt(ledger, PERIOD_END - 1)).toEqual({ ceiling: 'high', units: 9 });
    expect(allowanceAt(ledger, PERIOD_END)).toEqual({ ceiling: 'basic', units: 3 });
    expect(ledger.waiting.size).toBe(0);
    expect(ledger.conflicts).toEqual([]);
  });

  it('lets no organisation change another organisation’s grant, before or after it is recorded', () => {
    const foreign: GrantEvent = { ...smaller, key: 'evt-foreign', org: OTHER_ORG };
    for (const events of [[plan, foreign], [foreign, plan]]) {
      const ledger = foldGrants(events);
      expect(allowanceAt(ledger, PERIOD_END)).toEqual({ ceiling: 'high', units: 9 });
      expect(ledger.conflicts).toEqual([{ key: 'evt-foreign', why: 'foreign-grant' }]);
    }
  });

  it('changes nothing once a grant is revoked, whether the change arrives before or after its grant', () => {
    const refund: GrantEvent = { ...revokeBundle };
    for (const events of [[plan, refund, smaller], [refund, smaller, plan]]) {
      const ledger = foldGrants(events);
      expect(allowanceAt(ledger, PERIOD_END)).toEqual({ ceiling: 'high', units: 9 });
      expect(ledger.conflicts).toEqual([{ key: 'evt-smaller', why: 'already-revoked' }]);
    }
  });

  it('refuses a change at a moment that is not whole milliseconds, or with an allowance that is not whole', () => {
    const bad: GrantEvent[] = [
      { ...smaller, from: Number.NaN },
      { ...smaller, from: -1 },
      { ...smaller, from: PERIOD_END + 0.5 },
      { ...smaller, allowance: { ceiling: 'basic', units: -1 } },
      { ...smaller, allowance: { ceiling: 'premium' as 'high', units: 3 } },
    ];
    for (const change of bad) {
      const ledger = foldGrants([plan, change]);
      expect(ledger.receipts.get('evt-smaller')?.outcome).toBe('refused');
      expect(ledger.conflicts).toEqual([{ key: 'evt-smaller', why: 'malformed' }]);
      expect(allowanceAt(ledger, PERIOD_END)).toEqual({ ceiling: 'high', units: 9 });
    }
  });
});
