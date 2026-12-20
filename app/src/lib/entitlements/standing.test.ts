import { describe, expect, it } from 'vitest';

import type { TemplateId } from '@/lib/templates/catalog';

import type { Install } from './admission';
import { foldGrants, type Allowance, type GrantEvent, type Ledger } from './grants';
import { standings } from './standing';
import { TIER_UNITS, type TierId } from './tiers';

/**
 * Which installed workflows run at a moment (ADR-185, the owner's answer of 2026-12-20 to question 4): a workflow runs
 * while its grant gives it; when a package holds fewer units than its workflows hold, the oldest keep their places;
 * and a paused workflow stays installed. The owner's scenario, a smaller package at the end of a paid period, is in
 * `admission.test.ts` beside the admissions it changes.
 */

const ORG = 'org-1';
const OTHER_ORG = 'org-2';
const NOW = Date.parse('2026-12-20T10:00:00Z');
const DAY = 86_400_000;

type Granted = Extract<GrantEvent, { kind: 'granted' }>;

function packageOf(grant: string, allowance: Allowance): Granted {
  return { kind: 'granted', key: `evt-${grant}`, org: ORG, grant, products: [], allowance, source: 'test', endsAt: null };
}

function productOf(grant: string, products: TemplateId[]): Granted {
  return { kind: 'granted', key: `evt-${grant}`, org: ORG, grant, products, allowance: null, source: 'test', endsAt: null };
}

function installOf(id: string, product: TemplateId, tier: TierId, at: number, drawsOn = 'g-plan'): Install {
  return { id, product, drawsOn, tier, units: TIER_UNITS[tier], at };
}

function boughtOf(id: string, product: TemplateId, drawsOn: string): Install {
  return { id, product, drawsOn, tier: null, units: 0, at: NOW };
}

describe('the standing of a workflow already installed', () => {
  const underPackage = installOf('i-under', 'daily-report', 'medium', NOW, 'g-35');
  const bought = boughtOf('i-bought', 'content-repost', 'g-repost');
  const refund: GrantEvent = { kind: 'revoked', key: 'evt-refund', org: ORG, grant: 'g-35', reason: 'refund' };
  const grants = [packageOf('g-35', { ceiling: 'medium', units: 6 }), productOf('g-repost', ['content-repost'])];
  const standingOf = (ledger: Ledger, install: Install, now = NOW, org = ORG) => standings({ ledger, org, now, installed: [install] })[0];

  it('runs while the grant it was installed under gives it', () => {
    const ledger = foldGrants(grants);
    expect(standingOf(ledger, underPackage)).toEqual({ install: underPackage, runs: true });
    expect(standingOf(ledger, bought)).toEqual({ install: bought, runs: true });
  });

  it('pauses with a refunded package, and leaves a product bought alone running', () => {
    const ledger = foldGrants([...grants, refund]);
    expect(standingOf(ledger, underPackage)).toEqual({ install: underPackage, runs: false, why: 'revoked' });
    expect(standingOf(ledger, bought)).toEqual({ install: bought, runs: true });
  });

  it('pauses when its grant ends, and never runs through a grant that is not its organisation’s or does not give it', () => {
    const ledger = foldGrants([{ ...packageOf('g-35', { ceiling: 'medium', units: 6 }), endsAt: NOW + DAY }, productOf('g-repost', ['content-repost'])]);
    const notGiven: Install = { ...bought, product: 'lead-capture' };
    const unknown: Install = { ...bought, drawsOn: 'g-unknown' };

    expect(standingOf(ledger, underPackage, NOW + DAY - 1)).toEqual({ install: underPackage, runs: true });
    expect(standingOf(ledger, underPackage, NOW + DAY)).toEqual({ install: underPackage, runs: false, why: 'ended' });
    expect(standingOf(ledger, bought, NOW, OTHER_ORG)).toEqual({ install: bought, runs: false, why: 'no-grant' });
    expect(standingOf(ledger, notGiven)).toEqual({ install: notGiven, runs: false, why: 'not-given' });
    expect(standingOf(ledger, unknown)).toEqual({ install: unknown, runs: false, why: 'no-grant' });
  });
});

describe('when a package holds fewer units than its workflows', () => {
  it('counts each package’s room apart, so one package’s workflows never pause another’s', () => {
    const ledger = foldGrants([packageOf('g-a', { ceiling: 'medium', units: 3 }), packageOf('g-b', { ceiling: 'medium', units: 3 })]);
    const onA = installOf('i-a', 'daily-report', 'medium', NOW - DAY, 'g-a');
    const onB = installOf('i-b', 'daily-report', 'medium', NOW, 'g-b');
    expect(standings({ ledger, org: ORG, now: NOW, installed: [onA, onB] })).toEqual([
      { install: onA, runs: true },
      { install: onB, runs: true },
    ]);
  });

  it('breaks a tie between workflows installed at the same moment by their ids, whatever order they are read in', () => {
    const ledger = foldGrants([packageOf('g-plan', { ceiling: 'medium', units: 3 })]);
    const a = installOf('i-a', 'daily-report', 'medium', NOW);
    const b = installOf('i-b', 'daily-report', 'medium', NOW);
    const running = (installed: Install[]) =>
      standings({ ledger, org: ORG, now: NOW, installed })
        .filter((standing) => standing.runs)
        .map((standing) => standing.install.id);

    expect(running([a, b])).toEqual(['i-a']);
    expect(running([b, a])).toEqual(['i-a']);
  });

  it('never runs an install whose tier, units or time cannot be read, and gives it none of the room', () => {
    const ledger = foldGrants([packageOf('g-plan', { ceiling: 'high', units: 1 })]);
    const good = installOf('i-good', 'lead-capture', 'basic', NOW);
    const unreadable: Install[] = [
      { ...good, id: 'i-bad', units: -3 },
      { ...good, id: 'i-bad', units: 0.5 },
      { ...good, id: 'i-bad', units: Number.NaN },
      { ...good, id: 'i-bad', tier: 'premium' as TierId },
      { ...good, id: 'i-bad', at: Number.NaN },
    ];
    for (const bad of unreadable) {
      expect(standings({ ledger, org: ORG, now: NOW, installed: [bad, good] })).toEqual([
        { install: bad, runs: false, why: 'malformed' },
        { install: good, runs: true },
      ]);
    }
  });
});
