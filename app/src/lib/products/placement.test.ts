import { beforeAll, describe, expect, it } from 'vitest';

import { foldGrants, type GrantEvent } from '@/lib/entitlements/grants';
import type { TierId } from '@/lib/entitlements/tiers';
import type { TemplateId } from '@/lib/templates/catalog';
import { ORG_A, ORG_B, PRIVATE_REPORT_DOCUMENT, REPORT_DOCUMENT, SHORTS_DOCUMENT, sealed } from '@/test/releases';

import { placeInstall, type Allocation, type Placement, type PlacementInput } from './placement';
import type { Release } from './release';

/**
 * Installing a release on a server the organisation already has (`NewVisionRust/MASTER-PLAN.md` §4 "A server is not a
 * product", §5 steps 2, 3 and 7; R04, R05): a second product shares the allocation while every resource has room, and
 * when it does not the answer says what is short. No answer of it is an order.
 */

const NOW = Date.parse('2026-12-24T10:00:00Z');
const TIERS: ReadonlyMap<TemplateId, TierId> = new Map<TemplateId, TierId>([
  ['daily-report', 'medium'],
  ['content-repost', 'high'],
]);

const server: Allocation = { id: 'slot-1', org: ORG_A, size: { millicpus: 4_000, memoryMb: 8_192, scratchMb: 200_000, stages: 3 } };

const bundle: GrantEvent = {
  kind: 'granted',
  key: 'evt-bundle',
  org: ORG_A,
  grant: 'g-bundle',
  products: ['content-repost', 'daily-report'],
  allowance: null,
  source: 'test',
  endsAt: null,
};

let shorts: Release;
let report: Release;
let privateReport: Release;

beforeAll(async () => {
  [shorts, report, privateReport] = await Promise.all([sealed(SHORTS_DOCUMENT), sealed(REPORT_DOCUMENT), sealed(PRIVATE_REPORT_DOCUMENT)]);
});

function asked(release: Release, members: Partial<PlacementInput> = {}) {
  return placeInstall({
    releases: [shorts, report, privateReport],
    ledger: foldGrants([bundle]),
    org: ORG_A,
    now: NOW,
    tiers: TIERS,
    installed: [],
    allocation: server,
    release: release.digest,
    id: `i-${release.manifest.product}`,
    ...members,
  });
}

function placed(release: Release, members: Partial<PlacementInput> = {}): Placement {
  const answer = asked(release, members);
  if (!answer.placed) throw new Error(`refused: ${answer.why}`);
  return answer.placement;
}

describe('installing a release on an allocation', () => {
  it('puts a second product on the server the first one runs on, each with what its release reserves', () => {
    const first = placed(shorts);
    const second = placed(report, { installed: [first] });
    expect([first.allocation, second.allocation]).toEqual(['slot-1', 'slot-1']);
    expect(second).toEqual({
      id: 'i-daily-report',
      product: 'daily-report',
      drawsOn: 'g-bundle',
      tier: null,
      units: 0,
      at: NOW,
      allocation: 'slot-1',
      release: report.digest,
      resources: { millicpus: 250, memoryMb: 512, scratchMb: 1_000, stages: 1 },
    });
  });

  it('says what is short when the second product does not fit, and nothing else', () => {
    const small: Allocation = { ...server, size: { ...server.size, memoryMb: 4_600, scratchMb: 120_500 } };
    const first = placed(shorts, { allocation: small });
    expect(asked(report, { allocation: small, installed: [first] })).toEqual({
      placed: false,
      why: 'no-room',
      short: ['memoryMb', 'scratchMb'],
    });
  });

  it('counts only what sits on the server asked about', () => {
    const elsewhere: Placement = { ...placed(shorts), allocation: 'slot-2', resources: server.size };
    expect(asked(report, { installed: [elsewhere] }).placed).toBe(true);
    expect(asked(report, { installed: [{ ...elsewhere, allocation: 'slot-1' }] })).toMatchObject({ why: 'no-room' });
  });

  it('is not doubled by a grant event delivered again: one install for each product the bundle names', () => {
    const replayed = foldGrants(Array.from({ length: 50 }, () => bundle));
    const first = placed(report, { ledger: replayed });
    expect(asked(report, { ledger: replayed, installed: [first] })).toEqual({ placed: false, why: 'installed' });
  });

  it('refuses another organisation’s private release and another organisation’s server', () => {
    const theirs = foldGrants([{ ...bundle, org: ORG_B }]);
    const slot: Allocation = { ...server, id: 'slot-b', org: ORG_B };
    const other = { ledger: theirs, org: ORG_B, allocation: slot };
    expect(asked(privateReport, other)).toEqual({ placed: false, why: 'unknown-release' });
    expect(asked(report, { ...other, allocation: server })).toEqual({ placed: false, why: 'unknown-allocation' });
    expect(asked(report, other).placed).toBe(true);
    expect(asked(privateReport).placed).toBe(true);
  });

  it('refuses a product nothing granted, however much room there is', () => {
    expect(asked(report, { ledger: foldGrants([]) })).toEqual({ placed: false, why: 'no-right' });
  });
});
