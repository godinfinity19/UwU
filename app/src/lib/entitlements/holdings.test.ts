import { describe, expect, it } from 'vitest';

import type { TemplateId } from '@/lib/templates/catalog';

import type { Install } from './admission';
import { foldGrants, type Allowance, type GrantEvent } from './grants';
import { holdingsOf } from './holdings';
import { TIER_UNITS, type TierId } from './tiers';

/**
 * What an organisation holds, as its billing page says it (W-222 (h)): each grant in force with its terms, its end, the
 * units its workflows hold and which of them run, and the next change of its terms with the workflows that change
 * pauses, so the customer can choose which ones stay before it comes. It adds no rule: which workflow runs, now and
 * then, is `standings`.
 */

const ORG = 'org-1';
const NOW = Date.parse('2026-12-24T10:00:00Z');
const DAY = 86_400_000;

type Granted = Extract<GrantEvent, { kind: 'granted' }>;

const granted = (grant: string, terms: Partial<Pick<Granted, 'products' | 'allowance' | 'endsAt' | 'org'>>): Granted => ({
  kind: 'granted',
  key: `evt-${grant}`,
  org: ORG,
  grant,
  products: [],
  allowance: null,
  source: 'test',
  endsAt: null,
  ...terms,
});
const changed = (key: string, from: number, allowance: Allowance | null, grant = 'g-plan'): GrantEvent => ({
  kind: 'changed',
  key,
  org: ORG,
  grant,
  from,
  products: [],
  allowance,
});
const installOf = (id: string, product: TemplateId, tier: TierId | null, daysAgo: number, drawsOn = 'g-plan'): Install => ({
  id,
  product,
  drawsOn,
  tier,
  units: tier === null ? 0 : TIER_UNITS[tier],
  at: NOW - daysAgo * DAY,
});
const holdings = (events: readonly GrantEvent[], installed: readonly Install[] = [], now = NOW) =>
  holdingsOf({ ledger: foldGrants(events), org: ORG, now, installed });

const PLAN = granted('g-plan', { allowance: { ceiling: 'medium', units: 6 } });

describe('what an organisation holds', () => {
  it('is nothing without a grant in force: none, one of another organisation, one ended and one refunded', () => {
    expect(holdings([])).toEqual([]);
    expect(
      holdings([
        granted('g-theirs', { products: ['daily-report'], org: 'org-2' }),
        granted('g-ended', { products: ['daily-report'], endsAt: NOW }),
        granted('g-refunded', { products: ['daily-report'] }),
        { kind: 'revoked', key: 'evt-refund', org: ORG, grant: 'g-refunded', reason: 'refund' },
      ]),
    ).toEqual([]);
  });

  it('is each grant with its terms, its end, the units its own workflows hold, and which of them run, oldest first', () => {
    const events = [{ ...PLAN, endsAt: NOW + 30 * DAY }, granted('g-repost', { products: ['content-repost'] })];
    const installed = [
      installOf('i-new', 'daily-report', 'medium', 1),
      installOf('i-big', 'lead-capture', 'high', 2),
      installOf('i-old', 'daily-report', 'basic', 9),
      installOf('i-bought', 'content-repost', null, 3, 'g-repost'),
    ];
    expect(holdings(events, installed)).toEqual([
      {
        grant: 'g-plan',
        allowance: { ceiling: 'medium', units: 6 },
        products: [],
        endsAt: NOW + 30 * DAY,
        used: 13,
        installs: [
          { id: 'i-old', product: 'daily-report', units: 1, runs: true, pauses: false },
          { id: 'i-big', product: 'lead-capture', units: 9, runs: false, pauses: false },
          { id: 'i-new', product: 'daily-report', units: 3, runs: true, pauses: false },
        ],
        coming: null,
      },
      {
        grant: 'g-repost',
        allowance: null,
        products: ['content-repost'],
        endsAt: null,
        used: 0,
        installs: [{ id: 'i-bought', product: 'content-repost', units: 0, runs: true, pauses: false }],
        coming: null,
      },
    ]);
  });
});

describe('a smaller package on its way', () => {
  const installed = [installOf('i-old', 'content-repost', 'medium', 9), installOf('i-new', 'daily-report', 'medium', 1)];
  const smaller = changed('evt-smaller', NOW + 5 * DAY, { ceiling: 'medium', units: 3 });
  const comingOf = (events: readonly GrantEvent[]) => holdings(events, installed)[0]?.coming;

  it('says when, what it holds, and which workflows it pauses, while they still run', () => {
    const [holding] = holdings([PLAN, smaller], installed);
    expect(holding?.coming).toEqual({ at: NOW + 5 * DAY, allowance: { ceiling: 'medium', units: 3 }, products: [] });
    expect(holding?.installs.map(({ id, runs, pauses }) => [id, runs, pauses])).toEqual([
      ['i-old', true, false],
      ['i-new', true, true],
    ]);
  });

  it('pauses nothing once the customer removed one, which is how they choose', () => {
    const [holding] = holdings([PLAN, smaller], installed.slice(1));
    expect(holding?.installs.map(({ id, pauses }) => [id, pauses])).toEqual([['i-new', false]]);
  });

  it('is in force from its moment on, and no longer on its way', () => {
    const [holding] = holdings([PLAN, smaller], installed, NOW + 5 * DAY);
    expect(holding).toMatchObject({ allowance: { units: 3 }, coming: null, used: 6 });
    expect(holding?.installs.map(({ id, runs }) => [id, runs])).toEqual([
      ['i-old', true],
      ['i-new', false],
    ]);
  });

  it('is the next change that says anything new, by the customer’s last choice', () => {
    const later = changed('evt-later', NOW + 9 * DAY, { ceiling: 'basic', units: 1 });
    expect(comingOf([PLAN, later, smaller])?.at).toBe(NOW + 5 * DAY);
    expect(comingOf([PLAN, smaller, changed('evt-kept', NOW + 5 * DAY, { ceiling: 'medium', units: 6 })])).toBeNull();
  });

  it('is not said when the grant ends before it', () => {
    expect(comingOf([{ ...PLAN, endsAt: NOW + 5 * DAY }, smaller])).toBeNull();
  });

  it('says a product that is no longer given, and pauses its workflow', () => {
    const events = [granted('g-plan', { products: ['content-repost'] }), changed('evt-none', NOW + DAY, null)];
    const [holding] = holdings(events, [installOf('i-1', 'content-repost', null, 1)]);
    expect(holding?.coming).toEqual({ at: NOW + DAY, allowance: null, products: [] });
    expect(holding?.installs[0]?.pauses).toBe(true);
  });
});
